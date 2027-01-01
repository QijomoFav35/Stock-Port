"use client";
/**
 * ETH ⇄ USDC on Base (client): quote, then send. USDC sells add one exact approval for the AllowanceHolder,
 * skipped when the allowance already covers it. EIP-5792 wallets get one confirm; others confirm each call.
 */
import { MINING } from "@/lib/signSteps";
import { useCallback, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, isAddressEqual, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { KNOWN_CONTRACTS } from "@/lib/txGuard";
import { USDC_BASE } from "@/lib/constants";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";

export type SwapFrom = "ETH" | "USDC";
export type TokenQuote = {
  sellAmount: string;
  buyAmount: string;
  minBuyAmount: string;
  /** Chainlink's price, for the price impact. Missing when it couldn't be read. */
  ethUsd?: number;
  call: { to: Address; data: Hex; value: Hex };
  approval?: { token: Address; spender: Address; amount: string };
};
export type SwapStatus = "idle" | "quoting" | "review" | "confirming" | "pending" | "success" | "error";

export function useTokenSwap(signer: WalletClient | undefined, account: Address | undefined) {
  const [status, setStatus] = useState<SwapStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<TokenQuote & { from: SwapFrom }>();
  const [hashes, setHashes] = useState<Hash[]>([]);
  /** Only the newest price request may answer, and none once the wallet is open. */
  const latest = useRef(0);

  const getQuote = useCallback(
    async (from: SwapFrom, amount: bigint) => {
      if (!account) return;
      const n = ++latest.current;
      setStatus("quoting");
      setError(undefined);
      try {
        const res = await fetch("/api/swap/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ taker: account, from, amount: amount.toString() }),
        });
        const j = await res.json().catch(() => ({}));
        if (n !== latest.current) return;
        if (res.status === 451) throw new Error("Swaps are not available in your region.");
        if (!res.ok) throw new Error(j.message ?? "Couldn't get a price. Try again.");
        setQuote({ ...(j as TokenQuote), from });
        setStatus("review");
      } catch (e) {
        if (n !== latest.current) return;
        setStatus("error");
        setError(shortError(e));
      }
    },
    [account],
  );

  const cancel = useCallback(() => {
    latest.current++;
    setQuote(undefined);
    setStatus("idle");
    setError(undefined);
  }, []);

  const swap = useCallback(async () => {
    latest.current++;
    setError(undefined);
    try {
      if (!account || !quote) throw new Error("Connect your wallet to continue.");
      const holder = KNOWN_CONTRACTS.zeroExAllowanceHolder.address;
      // Same checks as the server, again here: only 0x's AllowanceHolder, only an exact USDC approval.
      if (!isAddressEqual(quote.call.to, holder)) throw new Error("Unexpected swap contract. Nothing was sent.");
      if (quote.approval && (!isAddressEqual(quote.approval.token, USDC_BASE) || !isAddressEqual(quote.approval.spender, holder))) {
        throw new Error("Unexpected approval. Nothing was sent.");
      }
      const walletClient = await resolveSigner(signer);
      const suffix = requireDataSuffix();
      const calls: { to: Address; data: Hex; value: Hex; label: string }[] = [];
      if (quote.approval) {
        const have = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, holder] });
        if (have < BigInt(quote.approval.amount)) {
          calls.push({
            to: USDC_BASE,
            data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [holder, BigInt(quote.approval.amount)] }),
            value: "0x0",
            label: "Approve USDC",
          });
        }
      }
      calls.push({ ...quote.call, label: quote.from === "ETH" ? "Swap ETH for USDC" : "Swap USDC for ETH" });

      const caps = await getBaseCapabilities(walletClient, account);
      const sent: Hash[] = [];
      if (caps.atomic && calls.length > 1) {
        setStatus("confirming");
        setStep("Confirm the swap in your wallet");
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
        sent.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
        if (st.status !== "success") throw new Error("The swap didn't go through. Nothing was swapped.");
      } else {
        const { plan, simulated } = await prepareSequential(walletClient, account, calls, (t) => setStep(t));
        let prevBlock: bigint | undefined;
        for (const [i, c] of plan.entries()) {
          setStatus("confirming");
          setStep(stepText(c, i, plan.length, simulated));
          const hash = await walletClient.sendTransaction({
            account,
            chain: base,
            ...(await gasFor(account, c, prevBlock)),
            to: c.to,
            value: BigInt(c.value ?? "0x0"),
            data: withBuilderCode(c.data),
          });
          sent.push(hash);
          setStatus("pending");
          setStep(MINING);
          const r = await waitMined(hash);
          sent[sent.length - 1] = r.transactionHash;
          prevBlock = r.blockNumber;
          if (r.status !== "success") throw new Error(`${c.label} didn't go through.`);
        }
      }
      setHashes(sent);
      reportTxs(sent);
      setStatus("success");
      setStep(undefined);
    } catch (e) {
      setStep(undefined);
      if (isUserRejection(e)) {
        setStatus("review");
        return;
      }
      setStatus("error");
      setError(shortError(e));
    }
  }, [account, quote, signer]);

  return { status, step, error, quote, hashes, getQuote, swap, cancel };
}
