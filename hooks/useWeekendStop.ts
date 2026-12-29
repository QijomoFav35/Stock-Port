"use client";
/**
 * Turn Weekend Stop on or off and read its state.
 * On = [approve the lending market's withdraw and repay helpers (once each), allow WeekendStop to withdraw up to your supplied
 * amount of one stock, set the stop]. Off = [clear the stop, set the withdraw allowance back to 0].
 * Every call is checked before the wallet opens.
 */
import { useCallback, useEffect, useState } from "react";
import { decodeFunctionData, encodeFunctionData, isAddressEqual, zeroAddress, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { refreshSoon } from "@/lib/refreshSoon";
import { AAVE_SPOKE } from "@/lib/aave";
import { GIVER, hf, positionManagerAbi } from "@/lib/loanGuard";
import { TAKER } from "@/lib/spendAgent";
import { MIN_STOP_POOL_USDC, OLD_WEEKEND_STOP, STOP_RESERVES, WEEKEND_STOP, WEEKEND_STOPS, stopPoolUsdc, takerWithdrawAbi, weekendStopAbi } from "@/lib/weekendStop";
import { resolveSigner } from "@/lib/signer";
import { corpActionBlock } from "@/lib/corporateActions";
import { reportTxs } from "@/lib/reportTx";
import { stoppedAfter } from "@/lib/partial";

type SendCall = { to: Address; data: Hex; label: string };

export type StopHolding = { symbol: string; token: Address; reserveId: bigint; supplied: bigint };
export type StopState = {
  on: boolean;
  /** The contract this stop lives on: the current one, or the first one until the user moves or turns it off. */
  at: Address;
  /** The stock of a stop still set on the first contract, also when a newer one is on (a move that stopped halfway). */
  oldSymbol?: string;
  symbol?: string;
  floor: number;
  target: number;
  /** Health with the stock at its 30-minute pool price (what Monday would likely print). */
  projected?: number;
  health?: number;
  ready: boolean;
  sellUsd?: number;
  takerOk: boolean;
  giverOk: boolean;
  allowance: bigint;
  holdings: StopHolding[];
};

function assertSafe(c: SendCall) {
  const ours = (a: Address) => WEEKEND_STOPS.some((s) => isAddressEqual(s, a));
  const fail = (why: string): never => {
    throw new Error(`Stopped for your safety: ${why}. Nothing was sent to your wallet.`);
  };
  if (isAddressEqual(c.to, AAVE_SPOKE)) {
    const d = decodeFunctionData({ abi: positionManagerAbi, data: c.data });
    const who = (d.args as readonly unknown[])[0] as Address;
    if (d.functionName !== "setUserPositionManager" || !(isAddressEqual(who, TAKER) || isAddressEqual(who, GIVER))) fail("lending call other than approving the withdraw or repay helper");
    return;
  }
  if (isAddressEqual(c.to, TAKER)) {
    const d = decodeFunctionData({ abi: takerWithdrawAbi, data: c.data });
    const args = d.args as readonly unknown[];
    if (d.functionName !== "approveWithdraw" || !isAddressEqual(args[0] as Address, AAVE_SPOKE) || !ours(args[2] as Address)) {
      fail("withdraw allowance to someone other than Weekend Stop");
    }
    return;
  }
  if (!ours(c.to)) fail("call to an unknown contract");
  const d = decodeFunctionData({ abi: weekendStopAbi, data: c.data });
  if (!["setStop", "clearStop"].includes(d.functionName)) fail("unexpected Weekend Stop function");
}

/** Clear a stop on the contract it lives on, and take back that contract's withdraw limit. */
function offCalls(at: Address, symbol?: string): SendCall[] {
  const calls: SendCall[] = [{ to: at, data: encodeFunctionData({ abi: weekendStopAbi, functionName: "clearStop" }), label: "Turn off Weekend Stop" }];
  const h = STOP_RESERVES.find((r) => r.symbol === symbol);
  if (h) {
    calls.push({
      to: TAKER,
      data: encodeFunctionData({ abi: takerWithdrawAbi, functionName: "approveWithdraw", args: [AAVE_SPOKE, h.reserveId, at, 0n] }),
      label: "Remove the withdraw limit",
    });
  }
  return calls;
}

export function useWeekendStop(signer: WalletClient | undefined, account: Address | undefined) {
  const [state, setState] = useState<StopState>();
  const [status, setStatus] = useState<"idle" | "confirming" | "pending" | "success" | "error">("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hashes, setHashes] = useState<Hash[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!WEEKEND_STOP || !account) return setState(undefined);
    const current = WEEKEND_STOP;
    let dead = false;
    (async () => {
      const supplied = await publicClient.multicall({
        allowFailure: true,
        contracts: STOP_RESERVES.map(
          (r) =>
            ({
              address: AAVE_SPOKE,
              abi: [{ type: "function", name: "getUserSuppliedAssets", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "uint256" }] }] as const,
              functionName: "getUserSuppliedAssets",
              args: [r.reserveId, account],
            }) as const,
        ),
      });
      const holdings: StopHolding[] = STOP_RESERVES.map((r, i) => ({
        symbol: r.symbol,
        token: r.token,
        reserveId: r.reserveId,
        supplied: supplied[i].status === "success" ? (supplied[i].result as bigint) : 0n,
      })).filter((h) => h.supplied > 0n);
      // A stop made on the first contract still works there, so show that one until the user has a new one.
      const stockAt = (a: Address) => publicClient.readContract({ address: a, abi: weekendStopAbi, functionName: "stops", args: [account] }).then((x) => x[0]);
      const [now, before] = OLD_WEEKEND_STOP ? await Promise.all([stockAt(current), stockAt(OLD_WEEKEND_STOP)]) : [zeroAddress, zeroAddress];
      const oldSymbol = isAddressEqual(before, zeroAddress) ? undefined : STOP_RESERVES.find((r) => isAddressEqual(r.token, before))?.symbol;
      const stop = OLD_WEEKEND_STOP && oldSymbol && isAddressEqual(now, zeroAddress) ? OLD_WEEKEND_STOP : current;
      const [s, p, takerOk, giverOk] = await publicClient.multicall({
        allowFailure: false,
        contracts: [
          { address: stop, abi: weekendStopAbi, functionName: "stops", args: [account] },
          { address: stop, abi: weekendStopAbi, functionName: "preview", args: [account] },
          { address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [account, TAKER] },
          { address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [account, GIVER] },
        ],
      });
      const st = s as unknown as readonly [Address, Address, Address, number, number, bigint, bigint, number, bigint];
      const pv = p as unknown as readonly [boolean, bigint, bigint, bigint, bigint, bigint];
      const on = !isAddressEqual(st[0], zeroAddress);
      const held = on ? STOP_RESERVES.find((r) => isAddressEqual(r.token, st[0])) : undefined;
      const allowance = held
        ? await publicClient.readContract({ address: TAKER, abi: takerWithdrawAbi, functionName: "withdrawAllowance", args: [AAVE_SPOKE, held.reserveId, account, stop] })
        : 0n;
      if (dead) return;
      setState({
        on,
        at: stop,
        oldSymbol,
        symbol: held?.symbol,
        floor: Number(st[5]) / 1e18,
        target: Number(st[6]) / 1e18,
        projected: on && pv[1] > 0n && pv[1] < 10n ** 30n ? Number(pv[1]) / 1e18 : undefined,
        health: pv[2] > 0n && pv[2] < 10n ** 30n ? Number(pv[2]) / 1e18 : undefined,
        ready: pv[0],
        sellUsd: on ? Number(pv[3]) / 1e8 : undefined,
        takerOk: takerOk as boolean,
        giverOk: giverOk as boolean,
        allowance,
        holdings,
      });
    })().catch((e) => !dead && setError(shortError(e)));
    return () => {
      dead = true;
    };
  }, [account, tick]);

  const send = useCallback(
    async (calls: SendCall[]) => {
      setError(undefined);
      setHashes([]);
      let steps: { label: string }[] = [];
      let done = 0; // steps already onchain, for wallets that confirm one by one
      try {
        if (!WEEKEND_STOP) throw new Error("Weekend Stop isn't deployed yet.");
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        const suffix = requireDataSuffix();
        for (const c of calls) assertSafe(c);
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });
        const caps = await getBaseCapabilities(walletClient, account);
        const out: Hash[] = [];
        if (caps.atomic && calls.length > 1) {
          setStatus("confirming");
          setStep("Confirm in your wallet");
          const { id } = await sendBundle(walletClient, {
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: 0n, data: caps.dataSuffix ? c.data : withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setStatus("pending");
          setStep("Waiting for Base confirmation");
          const st = await waitBundle(walletClient, id);
          out.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          if (st.status !== "success") throw new Error(`Transaction reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          const { plan, simulated } = await prepareSequential(walletClient, account, calls, (t) => setStep(t));
          steps = plan;
          let prevBlock: bigint | undefined;
          for (const [i, c] of plan.entries()) {
            setStatus("confirming");
            setStep(stepText(c, i, plan.length, simulated));
            const hash = await walletClient.sendTransaction({ account, chain: base, ...(await gasFor(account, c, prevBlock)), to: c.to, data: withBuilderCode(c.data) });
            out.push(hash);
            setStatus("pending");
            setStep("Waiting for confirmation");
            const r = await waitMined(hash);
            out[out.length - 1] = r.transactionHash;
            prevBlock = r.blockNumber;
            if (r.status !== "success") throw new Error(`${c.label} reverted (${hash}).`);
            done++;
          }
        }
        setHashes(out);
        reportTxs(out);
        setStatus("success");
        setStep(undefined);
        refreshSoon(() => setTick((t) => t + 1));
      } catch (e) {
        const halfway = stoppedAfter(steps, done, e);
        setStatus(!halfway && isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (halfway) {
          setError(halfway);
          refreshSoon(() => setTick((t) => t + 1));
        } else if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [signer, account],
  );

  /** Turn on (or change) the stop on one stock you supplied. floor/target as plain health numbers. */
  const arm = useCallback(
    async (symbol: string, floor: number, target: number, slippageBps: number) => {
      if (!WEEKEND_STOP || !account || !state) return send([]);
      const h = state.holdings.find((x) => x.symbol === symbol);
      if (!h) return setError(`You have no ${symbol} supplied as collateral.`);
      const action = await corpActionBlock([{ symbol, token: h.token }]);
      if (action) return setError(action);
      const depth = await stopPoolUsdc(h.token).catch(() => 0n);
      if (depth < MIN_STOP_POOL_USDC) return setError(`${symbol} doesn't have enough liquidity for a Weekend Stop right now ($50k minimum).`);
      const calls: SendCall[] = [];
      if (!state.takerOk) {
        calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [TAKER, true] }), label: "Allow limited withdrawals" });
      }
      if (!state.giverOk) {
        calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [GIVER, true] }), label: "Allow repayments" });
      }
      // The limit is what you have supplied today; the stop sells only what is needed, in steps.
      calls.push({
        to: TAKER,
        data: encodeFunctionData({ abi: takerWithdrawAbi, functionName: "approveWithdraw", args: [AAVE_SPOKE, h.reserveId, WEEKEND_STOP, h.supplied] }),
        label: `Allow Weekend Stop up to your ${symbol}`,
      });
      calls.push({
        to: WEEKEND_STOP,
        data: encodeFunctionData({ abi: weekendStopAbi, functionName: "setStop", args: [h.token, hf(floor), hf(target), BigInt(slippageBps)] }),
        label: "Set your Weekend Stop",
      });
      // Moving from the first contract: turn that stop off last, so the loan is never left without one.
      if (OLD_WEEKEND_STOP && state.oldSymbol) calls.push(...offCalls(OLD_WEEKEND_STOP, state.oldSymbol));
      return send(calls);
    },
    [account, state, send],
  );

  const disarm = useCallback(async () => {
    if (!WEEKEND_STOP || !account || !state?.on) return send([]);
    const calls = offCalls(state.at, state.symbol);
    if (OLD_WEEKEND_STOP && state.oldSymbol && !isAddressEqual(state.at, OLD_WEEKEND_STOP)) calls.push(...offCalls(OLD_WEEKEND_STOP, state.oldSymbol));
    return send(calls);
  }, [account, state, send]);

  return { deployed: !!WEEKEND_STOP, state, arm, disarm, status, step, error, hashes, builderCodeConfigured: !!DATA_SUFFIX };
}
