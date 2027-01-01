"use client";
/**
 * Rotate between baskets: [approve each stock sold, sell legs, approve USDC, buy legs].
 * One EIP-5792 atomic batch when the wallet supports it, so the buy can never run without the sells
 * (and nothing moves if any leg fails). Otherwise sequential txs, waiting for each receipt.
 * Every call is checked by lib/txGuard.ts before the wallet opens.
 */
import { MINING } from "@/lib/signSteps";
import { useCallback, useEffect, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, formatUnits, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { checkApproval, checkSellApproval, checkSellCall, checkSwapCall, contractName } from "@/lib/txGuard";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import type { RotateQuote } from "@/lib/rotateQuote";
import { resolveSigner } from "@/lib/signer";
import { BASKET_VAULT, vaultRotateCall } from "@/lib/basketVault";
import { reportTxs } from "@/lib/reportTx";
import { stoppedAfter } from "@/lib/partial";

export type RotateStatus = "idle" | "quoting" | "review" | "confirming" | "pending" | "success" | "error";
export type RotateResult = { mode: "batch" | "sequential"; txHashes: Hash[]; quote: RotateQuote };
type SendCall = { to: Address; data: Hex; value: Hex; label: string };

const approveCall = (token: Address, spender: Address, amount: bigint, label: string): SendCall => ({
  to: token,
  data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] }),
  value: "0x0",
  label,
});

export function useRotate(signer: WalletClient | undefined, account: Address | undefined) {
  const [status, setStatus] = useState<RotateStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<RotateQuote>();
  const [result, setResult] = useState<RotateResult>();
  const decideRef = useRef<(ok: boolean) => void>(undefined);
  const who = useRef(account);
  useEffect(() => {
    who.current = account;
  }, [account]);
  const confirm = useCallback(() => decideRef.current?.(true), []);
  const cancel = useCallback(() => decideRef.current?.(false), []);

  const rotate = useCallback(
    async (from: string, to: string, attestNonUS: boolean) => {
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
        setStep("Reading your bag and pricing the rotation");
        // What BasketVault holds rotates inside the vault (one tx, no approvals); what the wallet holds rotates as
        // before. Both happen in the same press.
        type Ans = { res: Response; body: RotateQuote & { error?: string; message?: string } };
        const ask = async (holder: "wallet" | "vault"): Promise<Ans> => {
          const res = await fetch("/api/swap/rotate", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ taker: account, from, to, attestNonUS: true, holder }),
          });
          return { res, body: await res.json().catch(() => ({})) };
        };
        const empty = (a: Ans) => a.res.status === 400 && (a.body.error === "nothing_to_rotate" || a.body.error === "vault_off");
        const [vr, wr] = await Promise.all([BASKET_VAULT ? ask("vault") : Promise.resolve(undefined), ask("wallet")]);
        if (vr?.res.status === 451 || wr.res.status === 451) throw new Error("Trading is not available in your region.");
        for (const a of [vr, wr]) if (a && !a.res.ok && !empty(a)) throw new Error(a.body.message ?? a.body.error ?? "Rotation quote failed");
        const vq = vr?.res.ok ? vr.body : undefined;
        const wq = wr.res.ok ? wr.body : undefined;
        if (!vq && !wq) throw new Error(wr.body.message ?? "Nothing to rotate.");

        // Safety checks before anything reaches the wallet.
        for (const part of [vq, wq]) {
          if (!part) continue;
          for (const a of part.sells.approvals) {
            const leg = part.sells.legs.find((l) => l.token.toLowerCase() === a.token.toLowerCase());
            checkSellApproval(leg?.provider ?? "aerodrome", a, part.sells.legs);
          }
          for (const c of part.sells.calls) checkSellCall(c.provider, c, account, part.sells.legs);
          checkApproval(part.buy.provider, part.buy.approval, BigInt(part.usdcIn));
          for (const c of part.buy.calls) checkSwapCall(part.buy.provider, c, account);
          if (part.buy.calls.some((c) => c.permit2)) throw new Error("This route needs a signature step Rotate doesn't support yet.");
        }
        const vaultCall = vq ? vaultRotateCall(vq.sells.calls, vq.buy.calls, account) : undefined;
        if (vq && !vaultCall) throw new Error("This rotation can't go through the vault right now. Withdraw to your wallet and rotate from there.");
        // One quote for the review screen: both parts added up.
        const q: RotateQuote =
          vq && wq
            ? {
                ...wq,
                sells: { legs: [...vq.sells.legs, ...wq.sells.legs], approvals: wq.sells.approvals, calls: [...vq.sells.calls, ...wq.sells.calls] },
                usdcIn: (BigInt(vq.usdcIn) + BigInt(wq.usdcIn)).toString(),
                buy: { ...wq.buy, legs: [...vq.buy.legs, ...wq.buy.legs] },
                expiresAt: Math.min(vq.expiresAt, wq.expiresAt),
              }
            : (vq ?? wq)!;

        if (who.current !== account) throw new Error("Your wallet changed while this rotation was priced. Nothing was sent.");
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
        if (Date.now() > q.expiresAt) throw new Error("This quote expired while you were reviewing. Tap Rotate again for a fresh price.");

        const calls: SendCall[] = [];
        if (vaultCall) calls.push({ ...vaultCall, value: "0x0", label: `Rotate ${q.from.name} to ${q.to.name}` });
        if (wq) {
          for (const a of wq.sells.approvals) {
            const allowance = await publicClient.readContract({ address: a.token, abi: erc20Abi, functionName: "allowance", args: [account, a.spender] });
            if (allowance < BigInt(a.amount)) calls.push(approveCall(a.token, a.spender, BigInt(a.amount), `Approve ${a.symbol}`));
          }
          calls.push(...wq.sells.calls.map(({ to: t, data, value, label }) => ({ to: t, data, value, label })));
          if (wq.buy.approval) {
            const allowance = await publicClient.readContract({
              address: wq.buy.approval.token,
              abi: erc20Abi,
              functionName: "allowance",
              args: [account, wq.buy.approval.spender],
            });
            if (allowance < BigInt(wq.buy.approval.amount)) {
              calls.push(approveCall(wq.buy.approval.token, wq.buy.approval.spender, BigInt(wq.buy.approval.amount), "Approve USDC"));
            }
          }
          calls.push(...wq.buy.calls.map(({ to: t, data, value, label }) => ({ to: t, data, value, label })));
        }

        const caps = await getBaseCapabilities(walletClient, account);
        const txHashes: Hash[] = [];
        let mode: RotateResult["mode"];
        if (caps.atomic) {
          mode = "batch";
          setStatus("confirming");
          setStep("Confirm the rotation in your wallet");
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
          if (st.status !== "success") throw new Error(`Rotation reverted (status ${st.statusCode}). Nothing moved.`);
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
            done++;
          }
        }
        const out = { mode, txHashes, quote: q };
        setResult(out);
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
    [signer, account],
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(undefined);
    setQuote(undefined);
    setError(undefined);
  }, []);

  return { rotate, confirm, cancel, reset, quote, status, step, error, result, builderCodeConfigured: !!DATA_SUFFIX };
}

export const usdText = (raw: string | bigint) => "$" + Number(formatUnits(BigInt(raw), 6)).toFixed(2);
export const spenderName = (a: Address) => contractName(a) ?? "o1 swap contract";
