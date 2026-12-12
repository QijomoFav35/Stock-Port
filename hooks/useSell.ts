"use client";
/**
 * Sell stocks for USDC: [approve each stock sold (exact amount), sell legs].
 * One EIP-5792 atomic batch when the wallet supports it, otherwise sequential txs.
 * Every call is checked by lib/txGuard.ts before the wallet opens; the USDC must come back to you.
 */
import { useCallback, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, shortError } from "@/lib/walletCaps";
import { checkSellApproval, checkSellCall } from "@/lib/txGuard";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import type { SellQuote } from "@/lib/sellQuote";
import { resolveSigner } from "@/lib/signer";
import { BASKET_VAULT, vaultSellCall } from "@/lib/basketVault";
import { reportTxs } from "@/lib/reportTx";

export type SellStatus = "idle" | "quoting" | "review" | "confirming" | "pending" | "success" | "error";
export type SellResult = { mode: "batch" | "sequential"; txHashes: Hash[]; quote: SellQuote };
export type SellTarget = { basket: string } | { symbol: string };
type SendCall = { to: Address; data: Hex; value: Hex; label: string };

export function useSell(signer: WalletClient | undefined, account: Address | undefined) {
  const [status, setStatus] = useState<SellStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<SellQuote>();
  const [result, setResult] = useState<SellResult>();
  const decideRef = useRef<(ok: boolean) => void>(undefined);
  const confirm = useCallback(() => decideRef.current?.(true), []);
  const cancel = useCallback(() => decideRef.current?.(false), []);

  const sell = useCallback(
    async (target: SellTarget, pctBps: number, attestNonUS: boolean) => {
      setError(undefined);
      setResult(undefined);
      setQuote(undefined);
      try {
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        if (!attestNonUS) throw new Error("Please confirm you are not a US person");
        const suffix = requireDataSuffix();
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });

        setStatus("quoting");
        setStep("Reading your balance and pricing the sale");
        // Stocks bought into BasketVault are sold from there first (one tx, no approvals); else from the wallet.
        const ask = (holder: "wallet" | "vault") =>
          fetch("/api/swap/sell", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ taker: account, ...target, pctBps, attestNonUS: true, holder }),
          });
        let fromVault = !!BASKET_VAULT;
        let res = await ask(fromVault ? "vault" : "wallet");
        if (fromVault && res.status === 400) {
          const body = (await res.clone().json().catch(() => ({}))) as { error?: string };
          if (body.error === "nothing_to_sell" || body.error === "vault_off") {
            fromVault = false;
            res = await ask("wallet");
          }
        }
        const q = (await res.json()) as SellQuote & { error?: string; message?: string };
        if (res.status === 451) throw new Error("Trading is not available in your region.");
        if (!res.ok) throw new Error(q.message ?? q.error ?? "Sell quote failed");

        // Safety checks before anything reaches the wallet.
        for (const a of q.sells.approvals) {
          const leg = q.sells.legs.find((l) => l.token.toLowerCase() === a.token.toLowerCase());
          checkSellApproval(leg?.provider ?? "aerodrome", a, q.sells.legs);
        }
        for (const c of q.sells.calls) checkSellCall(c.provider, c, account, q.sells.legs);

        setQuote(q);
        setStatus("review");
        setStep("Review and confirm");
        const ok = await new Promise<boolean>((resolve) => {
          decideRef.current = resolve;
        });
        decideRef.current = undefined;
        if (!ok) {
          setQuote(undefined);
          setStatus("idle");
          setStep(undefined);
          return;
        }
        if (Date.now() > q.expiresAt) throw new Error("This quote expired while you were reviewing. Tap Sell again for a fresh price.");

        const calls: SendCall[] = [];
        if (fromVault) {
          const v = vaultSellCall(q.sells.calls, account);
          if (!v) throw new Error("This sale can't go through the vault right now. Withdraw to your wallet and sell from there.");
          calls.push({ ...v, value: "0x0", label: q.sells.calls[0]?.label ?? "Sell" });
        }
        for (const a of fromVault ? [] : q.sells.approvals) {
          const allowance = await publicClient.readContract({ address: a.token, abi: erc20Abi, functionName: "allowance", args: [account, a.spender] });
          if (allowance < BigInt(a.amount)) {
            calls.push({
              to: a.token,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [a.spender, BigInt(a.amount)] }),
              value: "0x0",
              label: `Approve ${a.symbol}`,
            });
          }
        }
        if (!fromVault) calls.push(...q.sells.calls.map(({ to, data, value, label }) => ({ to, data, value, label })));

        const caps = await getBaseCapabilities(walletClient, account);
        const txHashes: Hash[] = [];
        let mode: SellResult["mode"];
        if (caps.atomic) {
          mode = "batch";
          setStatus("confirming");
          setStep("Confirm the sale in your wallet");
          const { id } = await walletClient.sendCalls({
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: BigInt(c.value), data: caps.dataSuffix ? c.data : withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setStatus("pending");
          setStep("Waiting for Base confirmation");
          const st = await walletClient.waitForCallsStatus({ id, timeout: 120_000 });
          txHashes.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          if (st.status !== "success") throw new Error(`Sale reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          mode = "sequential";
          const { plan, simulated } = await prepareSequential(walletClient, account, calls, (t) => setStep(t));
          let prevBlock: bigint | undefined;
          for (const [i, c] of plan.entries()) {
            setStatus("confirming");
            setStep(stepText(c, i, plan.length, simulated));
            const hash = await walletClient.sendTransaction({ account, chain: base, ...(await gasFor(account, c, prevBlock)), to: c.to, value: BigInt(c.value ?? "0x0"), data: withBuilderCode(c.data) });
            txHashes.push(hash);
            setStatus("pending");
            setStep("Waiting for confirmation");
            const r = await publicClient.waitForTransactionReceipt({ hash });
            prevBlock = r.blockNumber;
            if (r.status !== "success") {
              throw new Error(`${c.label} reverted (${hash}). Anything sold before this is now USDC in your wallet.`);
            }
          }
        }
        const out = { mode, txHashes, quote: q };
        setResult(out);
        reportTxs(txHashes);
        setStatus("success");
        setStep(undefined);
        return out;
      } catch (e) {
        setStatus(isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [signer, account],
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(undefined);
    setQuote(undefined);
    setError(undefined);
  }, []);

  return { sell, confirm, cancel, reset, quote, status, step, error, result, builderCodeConfigured: !!DATA_SUFFIX };
}
