"use client";
/**
 * Spend Agent on the /agent page: read the status, switch it on or update rules, pay once by hand (as a test),
 * and stop it. The server builds the txs; every call is checked here before the wallet opens.
 */
import { useCallback, useEffect, useState } from "react";
import { decodeFunctionData, isAddressEqual, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { getBaseCapabilities, isUserRejection, shortError } from "@/lib/walletCaps";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { AAVE_SPOKE, USDC_RESERVE } from "@/lib/aave";
import { positionManagerAbi } from "@/lib/loanGuard";
import { SPEND_AGENT, TAKER, spendAgentAbi, takerAbi } from "@/lib/spendAgent";
import type { SpendStatus } from "@/lib/spendPlan";

type Tx = { to: Address; data: Hex; description: string };

function assertSafe(c: Tx, agent: Address, account: Address) {
  const stop = (why: string): never => {
    throw new Error(`Stopped for your safety: ${why}. Nothing was sent to your wallet.`);
  };
  if (isAddressEqual(c.to, AAVE_SPOKE)) {
    const d = decodeFunctionData({ abi: positionManagerAbi, data: c.data });
    const a = d.args as readonly unknown[];
    if (d.functionName !== "setUserPositionManager" || !isAddressEqual(a[0] as Address, TAKER)) stop("Aave call other than allowing its Taker");
    return;
  }
  if (isAddressEqual(c.to, TAKER)) {
    const d = decodeFunctionData({ abi: takerAbi, data: c.data });
    const a = d.args as readonly unknown[];
    if (d.functionName !== "approveBorrow") stop("unexpected Taker function");
    if (!isAddressEqual(a[0] as Address, AAVE_SPOKE) || a[1] !== USDC_RESERVE.reserveId || !isAddressEqual(a[2] as Address, agent)) {
      stop("borrow limit for an unknown market or contract");
    }
    if ((a[3] as bigint) > 1_000_000_000n) stop("borrow limit over $1,000");
    return;
  }
  if (!isAddressEqual(c.to, agent)) stop("call to an unknown contract");
  const d = decodeFunctionData({ abi: spendAgentAbi, data: c.data });
  if (d.functionName === "spend") {
    if (!isAddressEqual((d.args as readonly unknown[])[0] as Address, account)) stop("payment for another wallet");
    return;
  }
  if (!["setRules", "setPayee", "stop"].includes(d.functionName)) stop("unexpected Spend Agent function");
}

export function useSpendAgent(walletClient: WalletClient | undefined, account: Address | undefined) {
  const [status, setStatus] = useState<SpendStatus>();
  const [loadError, setLoadError] = useState<string>();
  const [busy, setBusy] = useState<"idle" | "confirming" | "pending" | "success" | "error">("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hashes, setHashes] = useState<Hash[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!SPEND_AGENT || !account) return setStatus(undefined);
    let dead = false;
    setLoadError(undefined);
    fetch(`/api/agent/spend?wallet=${account}&action=status`)
      .then((r) => r.json())
      .then((j) => {
        if (dead) return;
        if (j.ok) setStatus(j as SpendStatus);
        else setLoadError(j.message ?? "Couldn't read the Spend Agent");
      })
      .catch((e) => !dead && setLoadError(shortError(e)));
    return () => {
      dead = true;
    };
  }, [account, tick]);

  const run = useCallback(
    async (query: string) => {
      setError(undefined);
      setHashes([]);
      try {
        if (!SPEND_AGENT) throw new Error("The Spend Agent isn't deployed yet.");
        if (!walletClient || !account) throw new Error("Connect a wallet first");
        const suffix = requireDataSuffix();
        setBusy("confirming");
        setStep("Checking your rules");
        const j = await fetch(`/api/agent/spend?wallet=${account}&${query}`).then((r) => r.json());
        if (!j.ok) throw new Error(j.message ?? "Refused");
        const calls = j.transactions as Tx[];
        if (calls.length === 0) throw new Error("Nothing to change.");
        for (const c of calls) assertSafe(c, SPEND_AGENT, account);
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });
        const caps = await getBaseCapabilities(walletClient, account);
        const out: Hash[] = [];
        if (caps.atomic && calls.length > 1) {
          setStep("Confirm in your wallet");
          const { id } = await walletClient.sendCalls({
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: 0n, data: withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setBusy("pending");
          setStep("Waiting for Base confirmation");
          const st = await walletClient.waitForCallsStatus({ id, timeout: 120_000 });
          out.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          if (st.status !== "success") throw new Error(`Transaction reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          for (const [i, c] of calls.entries()) {
            setBusy("confirming");
            setStep(`${c.description} (${i + 1}/${calls.length}): confirm in wallet`);
            const hash = await walletClient.sendTransaction({ account, chain: base, to: c.to, data: withBuilderCode(c.data) });
            out.push(hash);
            setBusy("pending");
            setStep("Waiting for confirmation");
            const r = await publicClient.waitForTransactionReceipt({ hash });
            if (r.status !== "success") throw new Error(`Step ${i + 1} reverted (${hash}).`);
          }
        }
        setHashes(out);
        setBusy("success");
        setStep(undefined);
        setTick((t) => t + 1);
      } catch (e) {
        setBusy(isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [walletClient, account],
  );

  return { deployed: !!SPEND_AGENT, status, loadError, busy, step, error, hashes, run, refresh: () => setTick((t) => t + 1) };
}
