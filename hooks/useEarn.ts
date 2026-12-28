"use client";
/**
 * Earn: lend USDC to the same pool stock borrowers borrow from.
 * Deposit = [approve exactly that USDC to the Spoke, supply it for yourself]. Withdraw = [withdraw to yourself].
 * Every call is checked before the wallet opens.
 */
import { useCallback, useEffect, useState } from "react";
import { decodeFunctionData, encodeFunctionData, erc20Abi, isAddressEqual, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { refreshSoon } from "@/lib/refreshSoon";
import { AAVE_SPOKE, USDC_RESERVE, spokeAbi } from "@/lib/aave";
import { USDC_BASE } from "@/lib/constants";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";
import { stoppedAfter } from "@/lib/partial";

type SendCall = { to: Address; data: Hex; label: string };
export type EarnState = { supplied: bigint; wallet: bigint };

function assertSafe(c: SendCall, account: Address) {
  const fail = (why: string): never => {
    throw new Error(`Stopped for your safety: ${why}. Nothing was sent to your wallet.`);
  };
  if (isAddressEqual(c.to, USDC_BASE)) {
    const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
    if (d.functionName !== "approve" || !isAddressEqual((d.args as readonly unknown[])[0] as Address, AAVE_SPOKE)) fail("USDC call other than an exact approval to the pool");
    return;
  }
  if (!isAddressEqual(c.to, AAVE_SPOKE)) fail("call to an unknown contract");
  const d = decodeFunctionData({ abi: spokeAbi, data: c.data });
  const args = d.args as readonly unknown[];
  if (!["supply", "withdraw"].includes(d.functionName)) fail("pool call other than deposit or withdraw");
  if (args[0] !== USDC_RESERVE.reserveId) fail("wrong asset");
  if (!isAddressEqual(args[2] as Address, account)) fail("deposit or withdraw for someone else");
}

export function useEarn(signer: WalletClient | undefined, account: Address | undefined) {
  const [state, setState] = useState<EarnState>();
  const [status, setStatus] = useState<"idle" | "confirming" | "pending" | "success" | "error">("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hashes, setHashes] = useState<Hash[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!account) return setState(undefined);
    let dead = false;
    publicClient
      .multicall({
        allowFailure: false,
        contracts: [
          { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserSuppliedAssets", args: [USDC_RESERVE.reserveId, account] },
          { address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [account] },
        ],
      })
      .then(([supplied, wallet]) => !dead && setState({ supplied: supplied as bigint, wallet: wallet as bigint }))
      .catch((e) => !dead && setError(shortError(e)));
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
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        const suffix = requireDataSuffix();
        for (const c of calls) assertSafe(c, account);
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

  const deposit = useCallback(
    (amount: bigint) => {
      if (!account || amount <= 0n) return Promise.resolve();
      return send([
        { to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, amount] }), label: "Approve USDC" },
        { to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "supply", args: [USDC_RESERVE.reserveId, amount, account] }), label: "Deposit USDC" },
      ]);
    },
    [account, send],
  );

  const withdraw = useCallback(
    (amount: bigint) => {
      if (!account || amount <= 0n) return Promise.resolve();
      return send([{ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "withdraw", args: [USDC_RESERVE.reserveId, amount, account] }), label: "Withdraw USDC" }]);
    },
    [account, send],
  );

  return { state, deposit, withdraw, status, step, error, hashes, builderCodeConfigured: !!DATA_SUFFIX };
}
