"use client";
/**
 * Spend Agent on the /agent page: read the status, switch it on or update rules, pay once by hand (as a test),
 * and stop it. The server builds the txs, but the browser does not trust them: every call is decoded and must
 * match, argument by argument, exactly what the user typed on the page. The wallet steps are labelled from the
 * decoded calls, never from server text.
 */
import { useCallback, useEffect, useState } from "react";
import { decodeFunctionData, formatUnits, isAddressEqual, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { refreshSoon } from "@/lib/refreshSoon";
import { AAVE_SPOKE, USDC_RESERVE } from "@/lib/aave";
import { positionManagerAbi } from "@/lib/loanGuard";
import { SPEND_AGENT, TAKER, spendAgentAbi, takerAbi } from "@/lib/spendAgent";
import type { SpendStatus } from "@/lib/spendPlan";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";
import { stoppedAfter } from "@/lib/partial";

/** What the user asked for on the page. Every server call is checked against this. */
export type SpendExpect =
  | { kind: "setup"; agent: Address; on: boolean; minHealth: bigint; maxPerPay: bigint; dailyCap: bigint; allowance?: bigint; payees: Address[] }
  | { kind: "pay"; payee: Address; amount: bigint }
  | { kind: "stop"; revokeTaker: boolean };

type Tx = { to: Address; data: Hex };
type Checked = Tx & { label: string };

const $ = (v: bigint) => `$${formatUnits(v, 6)}`;
const stop = (why: string): never => {
  throw new Error(`Stopped for your safety: ${why}. Nothing was sent to your wallet.`);
};

function check(calls: Tx[], expect: SpendExpect, agent: Address, account: Address): Checked[] {
  let rulesSeen = 0;
  const out = calls.map((c): Checked => {
    if (isAddressEqual(c.to, AAVE_SPOKE)) {
      const d = decodeFunctionData({ abi: positionManagerAbi, data: c.data });
      const [pm, approve] = d.args as readonly [Address, boolean];
      if (d.functionName !== "setUserPositionManager" || !isAddressEqual(pm, TAKER)) stop("Aave call other than the Taker permission");
      if (expect.kind === "setup" && approve === true) return { ...c, label: "Let Aave's Taker borrow for you, only up to your limit" };
      if (expect.kind === "stop" && expect.revokeTaker && approve === false) return { ...c, label: "Take back Aave's Taker permission" };
      return stop("unexpected change to Aave permissions");
    }
    if (isAddressEqual(c.to, TAKER)) {
      const d = decodeFunctionData({ abi: takerAbi, data: c.data });
      if (d.functionName !== "approveBorrow") stop("unexpected Taker function");
      const [spoke, reserveId, spender, amount] = d.args as readonly [Address, bigint, Address, bigint];
      if (!isAddressEqual(spoke, AAVE_SPOKE) || reserveId !== USDC_RESERVE.reserveId || !isAddressEqual(spender, agent)) stop("borrow limit for an unknown market or contract");
      const want = expect.kind === "setup" ? expect.allowance : expect.kind === "stop" ? 0n : undefined;
      if (want === undefined || amount !== want) stop("borrow limit different from the one you set");
      return { ...c, label: `Aave limit for the Spend Agent: ${$(amount)} in total` };
    }
    if (!isAddressEqual(c.to, agent)) stop("call to an unknown contract");
    const d = decodeFunctionData({ abi: spendAgentAbi, data: c.data });
    if (d.functionName === "setRules" && expect.kind === "setup") {
      const [ag, on, mh, per, day] = d.args as readonly [Address, boolean, bigint, bigint, bigint];
      if (!isAddressEqual(ag, expect.agent) || on !== expect.on || mh !== expect.minHealth || per !== expect.maxPerPay || day !== expect.dailyCap) {
        stop("rules different from the ones you typed");
      }
      rulesSeen++;
      return { ...c, label: `Rules: ${on ? "on" : "paused"}, agent ${ag.slice(0, 6)}…${ag.slice(-4)}, max ${$(per)} a payment, ${$(day)} a day` };
    }
    if (d.functionName === "setPayee" && expect.kind === "setup") {
      const [who, allowed] = d.args as readonly [Address, boolean];
      const listed = expect.payees.some((a) => isAddressEqual(a, who));
      if (allowed !== listed) stop("payee list different from the one you typed");
      return { ...c, label: `${allowed ? "Allow" : "Remove"} payee ${who}` };
    }
    if (d.functionName === "spend" && expect.kind === "pay") {
      const [user, payee, amount] = d.args as readonly [Address, Address, bigint, Hex];
      if (!isAddressEqual(user, account) || !isAddressEqual(payee, expect.payee) || amount !== expect.amount) stop("payment different from the one you typed");
      return { ...c, label: `Borrow ${$(amount)} against your stocks and pay ${payee}` };
    }
    if (d.functionName === "stop" && expect.kind === "stop") return { ...c, label: "Stop the Spend Agent" };
    return stop("unexpected Spend Agent function");
  });
  if (expect.kind === "setup" && rulesSeen !== 1) stop("rules missing from the setup");
  if (expect.kind === "pay" && out.length !== 1) stop("more than one call for a payment");
  return out;
}

export function useSpendAgent(signer: WalletClient | undefined, account: Address | undefined) {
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
    async (query: string, expect: SpendExpect) => {
      setError(undefined);
      setHashes([]);
      let steps: { label: string }[] = [];
      let done = 0; // steps already onchain, for wallets that confirm one by one
      try {
        if (!SPEND_AGENT) throw new Error("The Spend Agent isn't deployed yet.");
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        const suffix = requireDataSuffix();
        setBusy("confirming");
        setStep("Checking your rules");
        const j = await fetch(`/api/agent/spend?wallet=${account}&${query}`).then((r) => r.json());
        if (!j.ok) throw new Error(j.message ?? "Refused");
        const raw = (j.transactions as { to: Address; data: Hex }[]).map((t) => ({ to: t.to, data: t.data }));
        if (raw.length === 0) throw new Error("Nothing to change.");
        const calls = check(raw, expect, SPEND_AGENT, account);
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });
        const caps = await getBaseCapabilities(walletClient, account);
        const out: Hash[] = [];
        if (caps.atomic && calls.length > 1) {
          setStep("Confirm in your wallet");
          const { id } = await sendBundle(walletClient, {
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: 0n, data: withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setBusy("pending");
          setStep("Waiting for Base confirmation");
          const st = await waitBundle(walletClient, id);
          out.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          if (st.status !== "success") throw new Error(`Transaction reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          const { plan, simulated } = await prepareSequential(walletClient, account, calls, (t) => setStep(t));
          steps = plan;
          let prevBlock: bigint | undefined;
          for (const [i, c] of plan.entries()) {
            setBusy("confirming");
            setStep(stepText(c, i, plan.length, simulated));
            const hash = await walletClient.sendTransaction({ account, chain: base, ...(await gasFor(account, c, prevBlock)), to: c.to, data: withBuilderCode(c.data) });
            out.push(hash);
            setBusy("pending");
            setStep("Waiting for confirmation");
            const r = await waitMined(hash);
            out[out.length - 1] = r.transactionHash;
            prevBlock = r.blockNumber;
            if (r.status !== "success") throw new Error(`Step ${i + 1} reverted (${hash}).`);
            done++;
          }
        }
        setHashes(out);
        reportTxs(out);
        setBusy("success");
        setStep(undefined);
        refreshSoon(() => setTick((t) => t + 1));
      } catch (e) {
        const halfway = stoppedAfter(steps, done, e);
        setBusy(!halfway && isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (halfway) {
          setError(halfway);
          refreshSoon(() => setTick((t) => t + 1));
        } else if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [signer, account],
  );

  return { deployed: !!SPEND_AGENT, status, loadError, busy, step, error, hashes, run, refresh: () => setTick((t) => t + 1) };
}
