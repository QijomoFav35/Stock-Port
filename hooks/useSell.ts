"use client";
/**
 * Sell stocks for USDC: [approve each stock sold (exact amount), sell legs].
 * One EIP-5792 atomic batch when the wallet supports it, otherwise sequential txs.
 * Every call is checked by lib/txGuard.ts before the wallet opens; the USDC must come back to you.
 */
import { useSayIfAway } from "@/lib/undo";
import { MINING } from "@/lib/signSteps";
import { useCallback, useEffect, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { checkSellApproval, checkSellCall } from "@/lib/txGuard";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import type { SellQuote } from "@/lib/sellQuote";
import { resolveSigner } from "@/lib/signer";
import { BASKET_VAULT, vaultSellCall } from "@/lib/basketVault";
import { reportTxs } from "@/lib/reportTx";
import { received } from "@/lib/received";
import { USDC_BASE } from "@/lib/constants";
import { stoppedAfter } from "@/lib/partial";

export type SellStatus = "idle" | "quoting" | "review" | "confirming" | "pending" | "success" | "error";
export type SellResult = { mode: "batch" | "sequential"; txHashes: Hash[]; quote: SellQuote; /** USDC that really arrived, raw. Undefined when the wallet reported no transfer. */ got?: bigint };
export type SellTarget = { basket: string } | { symbol: string };
type SendCall = { to: Address; data: Hex; value: Hex; label: string };

export function useSell(signer: WalletClient | undefined, account: Address | undefined) {
  const sayIfAway = useSayIfAway();
  const [status, setStatus] = useState<SellStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<SellQuote>();
  const [result, setResult] = useState<SellResult>();
  const decideRef = useRef<(ok: boolean) => void>(undefined);
  const who = useRef(account);
  useEffect(() => {
    who.current = account;
  }, [account]);
  const confirm = useCallback(() => decideRef.current?.(true), []);
  const cancel = useCallback(() => decideRef.current?.(false), []);

  const sell = useCallback(
    /** `share` in basis points, or a function that works it out from the balance at that moment. */
    async (target: SellTarget, share: number | (() => Promise<number>), attestNonUS: boolean) => {
      setError(undefined);
      setResult(undefined);
      setQuote(undefined);
      let steps: { label: string }[] = [];
      let done = 0; // steps already onchain, for wallets that confirm one by one
      try {
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        if (!attestNonUS) throw new Error("Please confirm you are not a US person");
        const suffix = requireDataSuffix();
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });

        setStatus("quoting");
        setStep("Reading your balance and pricing the sale");
        const pctBps = typeof share === "number" ? share : await share();
        // Sell what BasketVault holds for you (one tx, no approvals) and what the wallet holds, in one go.
        type Ans = { res: Response; body: SellQuote & { error?: string; message?: string } };
        const ask = async (holder: "wallet" | "vault"): Promise<Ans> => {
          const res = await fetch("/api/swap/sell", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ taker: account, ...target, pctBps, attestNonUS: true, holder }),
          });
          return { res, body: await res.json().catch(() => ({})) };
        };
        const empty = (a: Ans) => a.res.status === 400 && (a.body.error === "nothing_to_sell" || a.body.error === "vault_off");
        const [vr, wr] = await Promise.all([BASKET_VAULT ? ask("vault") : Promise.resolve(undefined), ask("wallet")]);
        if (vr?.res.status === 451 || wr.res.status === 451) throw new Error("Trading is not available in your region.");
        // Refuse a half sale: if either side failed for a reason other than "nothing there", stop and say why.
        for (const a of [vr, wr]) if (a && !a.res.ok && !empty(a)) throw new Error(a.body.message ?? a.body.error ?? "Sell quote failed");
        const vq = vr?.res.ok ? vr.body : undefined;
        const wq = wr.res.ok ? wr.body : undefined;
        if (!vq && !wq) throw new Error(wr.body.message ?? "Nothing to sell.");

        // Safety checks before anything reaches the wallet.
        for (const part of [vq, wq]) {
          if (!part) continue;
          for (const a of part.sells.approvals) {
            const leg = part.sells.legs.find((l) => l.token.toLowerCase() === a.token.toLowerCase());
            checkSellApproval(leg?.provider ?? "aerodrome", a, part.sells.legs);
          }
          for (const c of part.sells.calls) checkSellCall(c.provider, c, account, part.sells.legs);
        }
        const vaultCall = vq ? vaultSellCall(vq.sells.calls, account) : undefined;
        if (vq && !vaultCall) throw new Error("This sale can't go through the vault right now. Withdraw to your wallet and sell from there.");
        // One quote for the review screen: both parts added up.
        const q: SellQuote =
          vq && wq
            ? {
                ...wq,
                sells: { legs: [...vq.sells.legs, ...wq.sells.legs], approvals: wq.sells.approvals, calls: [...vq.sells.calls, ...wq.sells.calls] },
                minUsdc: (BigInt(vq.minUsdc) + BigInt(wq.minUsdc)).toString(),
                navUsd: vq.navUsd + wq.navUsd,
                expiresAt: Math.min(vq.expiresAt, wq.expiresAt),
              }
            : (vq ?? wq)!;

        if (who.current !== account) throw new Error("Your wallet changed while this sale was priced. Nothing was sent.");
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
        if (vaultCall) calls.push({ ...vaultCall, value: "0x0", label: vq!.sells.calls[0]?.label ?? "Sell" });
        for (const a of wq?.sells.approvals ?? []) {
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
        if (wq) calls.push(...wq.sells.calls.map(({ to, data, value, label }) => ({ to, data, value, label })));

        const caps = await getBaseCapabilities(walletClient, account);
        const txHashes: Hash[] = [];
        const logs: Parameters<typeof received>[0][number][] = [];
        let mode: SellResult["mode"];
        if (caps.atomic) {
          mode = "batch";
          setStatus("confirming");
          setStep("Confirm the sale in your wallet");
          const { id } = await sendBundle(walletClient, {
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: BigInt(c.value), data: caps.dataSuffix ? c.data : withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setStatus("pending");
          setStep("Waiting for Base confirmation");
          const st = await waitBundle(walletClient, id);
          txHashes.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          logs.push(...(st.receipts ?? []).flatMap((r) => r.logs ?? []));
          if (st.status !== "success") throw new Error(`Sale reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          mode = "sequential";
          const { plan, simulated } = await prepareSequential(walletClient, account, calls, (t) => setStep(t));
          steps = plan;
          let prevBlock: bigint | undefined;
          for (const [i, c] of plan.entries()) {
            setStatus("confirming");
            setStep(stepText(c, i, plan.length, simulated));
            const hash = await walletClient.sendTransaction({ account, chain: base, ...(await gasFor(account, c, prevBlock)), to: c.to, value: BigInt(c.value ?? "0x0"), data: withBuilderCode(c.data) });
            txHashes.push(hash);
            setStatus("pending");
            setStep(MINING);
            const r = await waitMined(hash);
            txHashes[txHashes.length - 1] = r.transactionHash;
            prevBlock = r.blockNumber;
            if (r.status !== "success") {
              throw new Error(`${c.label} reverted (${hash}). Anything sold before this is now USDC in your wallet.`);
            }
            logs.push(...r.logs);
            done++;
          }
        }
        const net = received(logs, USDC_BASE, account);
        const out: SellResult = { mode, txHashes, quote: q, got: net > 0n ? net : undefined };
        setResult(out);
        sayIfAway(`You sold ${q.target.name}`, "/dashboard");
        reportTxs(txHashes);
        setStatus("success");
        setStep(undefined);
        return out;
      } catch (e) {
        const halfway = stoppedAfter(steps, done, e);
        setStatus(!halfway && isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (halfway) {
          setError(halfway);
        } else if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [signer, account, sayIfAway],
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(undefined);
    setQuote(undefined);
    setError(undefined);
  }, []);

  return { sell, confirm, cancel, reset, quote, status, step, error, result, builderCodeConfigured: !!DATA_SUFFIX };
}
