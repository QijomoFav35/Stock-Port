"use client";
/**
 * Dust Sweep (client): scan the wallet, quote, then send everything in one go.
 * Bundle: [approve dust 1, sell dust 1, …, approve USDC, buy basket]. Approvals are exact and
 * skipped when the allowance already covers it. EIP-5792 wallets (Rabby, Coinbase Wallet, Base
 * Account, MetaMask smart account) get ONE confirm; others confirm each call in order.
 */
import { useCallback, useState } from "react";
import { encodeFunctionData, erc20Abi, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { checkApproval, checkDustSell, checkSwapCall } from "@/lib/txGuard";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { resolveSigner } from "@/lib/signer";
import type { DustLeg, DustQuote, DustToken } from "@/lib/dust";
import { reportTxs } from "@/lib/reportTx";
import { stoppedAfter } from "@/lib/partial";

export type SweepStatus = "idle" | "scanning" | "quoting" | "review" | "confirming" | "pending" | "success" | "error";
export type SweepResult = { mode: "batch" | "sequential"; txHashes: Hash[]; quote: DustQuote };
type SendCall = { to: Address; data: Hex; value: Hex; label: string };

async function postQuote(account: Address, items: DustToken[], basketId: string): Promise<DustQuote> {
  const res = await fetch("/api/swap/dust", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      taker: account,
      attestNonUS: true,
      basketId,
      items: items.map((t) => ({ token: t.token, symbol: t.symbol, amount: t.balance, usd: Math.round(t.usd * 100) / 100 })),
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 451) throw new Error("Trading is not available in your region.");
  if (!res.ok) throw new QuoteFail(j.message ?? j.error ?? "Quote failed", j.legs);
  return j as DustQuote;
}

class QuoteFail extends Error {
  constructor(message: string, public legs?: DustLeg[]) {
    super(message);
  }
}

export function useDustSweep(signer: WalletClient | undefined, account: Address | undefined) {
  const [status, setStatus] = useState<SweepStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [tokens, setTokens] = useState<DustToken[]>();
  const [hidden, setHidden] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [quote, setQuote] = useState<DustQuote>();
  const [legs, setLegs] = useState<DustLeg[]>();
  const [result, setResult] = useState<SweepResult>();
  const [picked, setPicked] = useState<{ items: DustToken[]; basketId: string }>();

  const scan = useCallback(async () => {
    if (!account) return;
    setStatus("scanning");
    setError(undefined);
    try {
      const res = await fetch(`/api/swap/dust?wallet=${account}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.message ?? "Couldn't read your tokens");
      setTokens(j.tokens);
      setHidden(j.hidden ?? 0);
      setEnabled(j.enabled !== false);
      setStatus("idle");
    } catch (e) {
      setStatus("error");
      setError(shortError(e));
    }
  }, [account]);

  /** Step 1: quote the picked tokens and show what each one sells for (or why it's skipped). */
  const review = useCallback(
    async (items: DustToken[], basketId: string) => {
      if (!account) return;
      setStatus("quoting");
      setStep("Finding routes");
      setError(undefined);
      setLegs(undefined);
      setQuote(undefined);
      try {
        const q = await postQuote(account, items, basketId);
        setQuote(q);
        setLegs(q.legs);
        setPicked({ items, basketId });
        setStatus("review");
        setStep(undefined);
      } catch (e) {
        if (e instanceof QuoteFail && e.legs) setLegs(e.legs);
        setStatus("error");
        setError(shortError(e));
      }
    },
    [account],
  );

  const cancel = useCallback(() => {
    setStatus("idle");
    setQuote(undefined);
    setLegs(undefined);
  }, []);

  /** Step 2: build the bundle, check every call, send. A quote older than its expiry is refreshed first. */
  const sweep = useCallback(async () => {
    let steps: { label: string }[] = [];
    let done = 0; // steps already onchain, for wallets that confirm one by one
    try {
      if (!account || !picked) throw new Error("Connect your wallet to continue.");
      const walletClient = await resolveSigner(signer);
      const suffix = requireDataSuffix();
      let q = quote!;
      if (!q || Date.now() > q.expiresAt) {
        setStatus("quoting");
        setStep("Refreshing prices");
        q = await postQuote(account, picked.items, picked.basketId);
        setQuote(q);
        setLegs(q.legs);
      }
      const ok = q.legs.filter((l): l is Extract<DustLeg, { status: "ok" }> => l.status === "ok");
      const total = BigInt(q.totalUsdc);

      // Safety checks before the wallet opens (lib/txGuard.ts).
      for (const l of ok) checkDustSell({ token: l.token, amount: l.sellAmount }, l.approval, l.call);
      checkApproval("aerodrome", q.basket.approval, total);
      for (const c of q.basket.calls) checkSwapCall("aerodrome", c, account);

      const allowances = await Promise.all([
        ...ok.map((l) =>
          publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "allowance", args: [account, l.approval.spender] }),
        ),
        q.basket.approval
          ? publicClient.readContract({ address: q.basket.approval.token, abi: erc20Abi, functionName: "allowance", args: [account, q.basket.approval.spender] })
          : Promise.resolve(0n),
      ]);
      const approve = (token: Address, spender: Address, amount: string, label: string): SendCall => ({
        to: token,
        data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, BigInt(amount)] }),
        value: "0x0",
        label,
      });
      const calls: SendCall[] = [];
      ok.forEach((l, i) => {
        if (allowances[i] < BigInt(l.sellAmount)) calls.push(approve(l.token, l.approval.spender, l.sellAmount, `Approve ${l.symbol}`));
        calls.push({ ...l.call, label: `Sell ${l.symbol}` });
      });
      const ba = q.basket.approval;
      if (ba && allowances[ok.length] < BigInt(ba.amount)) calls.push(approve(ba.token, ba.spender, ba.amount, "Approve USDC"));
      for (const c of q.basket.calls) calls.push({ to: c.to, data: c.data, value: c.value, label: c.label });

      const caps = await getBaseCapabilities(walletClient, account);
      const txHashes: Hash[] = [];
      let mode: SweepResult["mode"];
      if (caps.atomic) {
        mode = "batch";
        setStatus("confirming");
        setStep("Confirm the sweep in your wallet");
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
        if (st.status !== "success") throw new Error(`Sweep failed (status ${st.statusCode}). Nothing was swapped.`);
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
          setStep("Waiting for confirmation");
          const r = await waitMined(hash);
          txHashes[txHashes.length - 1] = r.transactionHash;
            prevBlock = r.blockNumber;
          if (r.status !== "success") throw new Error(`${c.label} reverted (${hash})`);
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
      setStep(undefined);
      const halfway = stoppedAfter(steps, done, e);
      if (halfway) {
        // The old quote still holds what was just sold, so start over with a fresh one.
        setQuote(undefined);
        setLegs(undefined);
        setStatus("error");
        setError(halfway);
        return;
      }
      // Rejected in the wallet: nothing was sent, go back to the reviewed quote.
      if (isUserRejection(e)) {
        setStatus("review");
        return;
      }
      setStatus("error");
      setError(shortError(e));
    }
  }, [signer, account, quote, picked]);

  return { scan, review, sweep, cancel, status, step, error, tokens, hidden, enabled, legs, quote, result };
}
