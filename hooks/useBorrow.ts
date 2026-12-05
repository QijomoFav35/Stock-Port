"use client";
/**
 * Borrow USDC against tokenized stocks on Aave V4 (Base), and pay it back.
 *
 * Borrow: [approve stock to the Spoke, supply, use as collateral (first time), borrow USDC to you].
 * Repay:  [approve USDC to the Spoke, repay, withdraw the stock back to you].
 * Buy and borrow: [approve USDC to Aerodrome, buy each stock to you, approve + supply each stock's guaranteed
 *   minimum to the Spoke, use as collateral, borrow USDC]. Anything above the minimum stays in your wallet.
 * Borrow can also arm Loan Guard in the same confirmation: [..., borrow, let Aave's Giver repay (first time),
 *   set the guard (first time), approve USDC to Loan Guard, fund it with part of the loan].
 * One EIP-5792 atomic batch when the wallet supports it. Otherwise approvals become permit signatures and pool
 * calls share one pool multicall (lib/permit.ts), simulated on Base before the first prompt.
 * Every call is checked before the wallet opens: only the Aave Spoke or an exact approval to it,
 * only known reserves, and every position is the connected wallet's own.
 */
import { useCallback, useEffect, useState } from "react";
import { decodeFunctionData, encodeFunctionData, erc20Abi, formatUnits, isAddressEqual, type Address, type Hash, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { getBaseCapabilities, isUserRejection, shortError } from "@/lib/walletCaps";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { FEE_WALLET, LEVERAGE_FEE_BPS, USDC_BASE } from "@/lib/constants";
import { checkApproval, checkSellCall, checkSwapCall } from "@/lib/txGuard";
import { AERODROME_ROUTER, buildAerodromeSells, decodeRouterSwaps } from "@/lib/aerodrome";
import type { PortQuote } from "@/lib/basketQuote";
import {
  AAVE_ORACLE,
  AAVE_SPOKE,
  MIN_HEALTH,
  RAY,
  STOCK_RESERVES,
  USDC_RESERVE,
  VALUE_SCALE,
  aaveOracleAbi,
  reserveById,
  spokeAbi,
  type AaveReserve,
  minHealthNow,
} from "@/lib/aave";
import { NAV_DRIFT_MAX_PCT } from "@/lib/peg";
import { corpActionBlock } from "@/lib/corporateActions";
import { GIVER, GUARD_PRESETS, LOAN_GUARD, hf, loanGuardAbi, positionManagerAbi } from "@/lib/loanGuard";
import { resolveSigner } from "@/lib/signer";
import { setWatchesCall } from "@/lib/guardWatches";
import { reportTxs } from "@/lib/reportTx";
import { compressCalls, simulatePlan } from "@/lib/permit";
import { refreshSoon } from "@/lib/refreshSoon";

export type StockRow = {
  reserve: AaveReserve;
  price: number; // USD
  wallet: bigint; // stock in the wallet, raw (8 decimals)
  supplied: bigint; // stock deposited on Aave, raw
  usingAsCollateral: boolean;
};
export type Account = {
  collateralUsd: number;
  avgCollateralFactor: number;
  debtUsd: number;
  debtRaw: bigint; // USDC owed, raw (6 decimals)
  health: number; // Infinity with no debt
};
export type Market = { usdcAvailable: number; borrowApy?: number; factors: Record<string, number> };
export type BorrowStatus = "idle" | "confirming" | "pending" | "success" | "error";
/** `checked`: a swap call already validated by lib/txGuard.ts (checkApproval / checkSwapCall). */
type SendCall = { to: Address; data: Hex; label: string; checked?: true };

const NOBODY = "0x0000000000000000000000000000000000000001" as Address;
/** Interest accrues while you confirm, so a full repay sends the debt plus a little. If Aave doesn't cap it, the batch reverts and nothing moves. */
const REPAY_BUFFER_BPS = 5n; // 0.05%
const REPAY_BUFFER_MIN = 10_000n; // $0.01

function assertSafe(c: SendCall, account: Address) {
  const stop = (why: string): never => {
    throw new Error(`Stopped for your safety: ${why}. Nothing was sent to your wallet.`);
  };
  // Loan Guard legs of a borrow: only configure/fund on Loan Guard, an exact USDC approval to it, and Aave's Giver.
  if (LOAN_GUARD && isAddressEqual(c.to, LOAN_GUARD)) {
    const d = decodeFunctionData({ abi: loanGuardAbi, data: c.data });
    if (!["configure", "fund", "setWatches"].includes(d.functionName)) stop("unexpected Loan Guard function");
    return;
  }
  if (LOAN_GUARD && isAddressEqual(c.to, USDC_BASE)) {
    const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
    const spender = (d.args as readonly unknown[] | undefined)?.[0] as Address | undefined;
    if (d.functionName === "approve" && spender && isAddressEqual(spender, LOAN_GUARD)) return;
  }
  if (isAddressEqual(c.to, AAVE_SPOKE) && c.data.startsWith(encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [GIVER, true] }).slice(0, 10))) {
    const d = decodeFunctionData({ abi: positionManagerAbi, data: c.data });
    const args = d.args as readonly unknown[];
    if (!isAddressEqual(args[0] as Address, GIVER)) stop("Aave call other than approving its Giver");
    return;
  }
  const isToken = isAddressEqual(c.to, USDC_BASE) || STOCK_RESERVES.some((r) => isAddressEqual(r.token, c.to));
  if (isToken) {
    const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
    const spender = (d.args as readonly unknown[] | undefined)?.[0] as Address | undefined;
    if (d.functionName !== "approve" || !spender || !isAddressEqual(spender, AAVE_SPOKE)) stop("token call other than an approval to Aave");
    return;
  }
  if (!isAddressEqual(c.to, AAVE_SPOKE)) stop("call to an unknown contract");
  const d = decodeFunctionData({ abi: spokeAbi, data: c.data });
  if (!["supply", "borrow", "repay", "withdraw", "setUsingAsCollateral"].includes(d.functionName)) stop("unexpected Aave function");
  const args = d.args as readonly unknown[];
  if (!reserveById(args[0] as bigint)) stop("unknown Aave reserve");
  if (!isAddressEqual(args[2] as Address, account)) stop("the position would belong to another address");
}

/** Health factor after adding `addCollUsd` of collateral at factor `cf` and `addDebtUsd` of debt. */
export function healthAfter(a: Account, addCollUsd: number, cf: number, addDebtUsd: number) {
  const weighted = a.collateralUsd * a.avgCollateralFactor + addCollUsd * cf;
  const debt = a.debtUsd + addDebtUsd;
  return debt <= 0 ? Infinity : weighted / debt;
}

/** Most USDC you can borrow while keeping health at or above today's floor (stricter while the market is closed). */
export function safeBorrowUsd(a: Account, addCollUsd: number, cf: number) {
  const weighted = a.collateralUsd * a.avgCollateralFactor + addCollUsd * cf;
  return Math.max(0, weighted / minHealthNow() - a.debtUsd);
}

/** Price of this stock at which the account hits health 1.0, other collateral unchanged. 0 = no risk. */
export function liquidationPrice(a: Account, row: StockRow, addQty: number, addDebtUsd: number, cf: number) {
  const qty = Number(row.supplied) / 1e8 + addQty;
  if (qty <= 0) return 0;
  const thisWeighted = row.usingAsCollateral ? (Number(row.supplied) / 1e8) * row.price * cf : 0;
  const otherWeighted = a.collateralUsd * a.avgCollateralFactor - thisWeighted;
  const need = a.debtUsd + addDebtUsd - otherWeighted;
  return need <= 0 ? 0 : need / (qty * cf);
}

/** Arm Loan Guard and fund it with `guardFund` USDC (raw): Giver permission and Balanced preset the first time. */
async function guardCalls(account: Address, guardFund: bigint, stock?: string): Promise<SendCall[]> {
  const calls: SendCall[] = [];
  if (!LOAN_GUARD || guardFund <= 0n) return calls;
  const [g, giverOk, allowance] = await publicClient.multicall({
    allowFailure: false,
    contracts: [
      { address: LOAN_GUARD, abi: loanGuardAbi, functionName: "guards", args: [account] },
      { address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [account, GIVER] },
      { address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, LOAN_GUARD] },
    ],
  });
  if (!giverOk) {
    calls.push({
      to: AAVE_SPOKE,
      data: encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [GIVER, true] }),
      label: "Let Aave's Giver repay for you",
    });
  }
  if ((g as unknown as readonly bigint[])[1] === 0n) {
    const p = GUARD_PRESETS.find((x) => x.id === "balanced")!;
    calls.push({
      to: LOAN_GUARD,
      data: encodeFunctionData({ abi: loanGuardAbi, functionName: "configure", args: [hf(p.trigger), hf(p.target), hf(p.weekend)] }),
      label: "Turn on Loan Guard",
    });
  }
  const watch = await setWatchesCall(account, stock ? [stock] : []);
  if (watch) calls.push(watch);
  if ((allowance as bigint) < guardFund) {
    calls.push({ to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LOAN_GUARD, guardFund] }), label: "Approve USDC for Loan Guard" });
  }
  calls.push({ to: LOAN_GUARD, data: encodeFunctionData({ abi: loanGuardAbi, functionName: "fund", args: [guardFund] }), label: "Fund Loan Guard" });
  return calls;
}

export function useBorrow(signer: WalletClient | undefined, account: Address | undefined) {
  const [rows, setRows] = useState<StockRow[]>();
  const [acct, setAcct] = useState<Account>();
  const [market, setMarket] = useState<Market>();
  const [loadError, setLoadError] = useState<string>();
  const [status, setStatus] = useState<BorrowStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hashes, setHashes] = useState<Hash[]>([]);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const who = account ?? NOBODY;
        const per = await publicClient.multicall({
          allowFailure: false,
          contracts: STOCK_RESERVES.flatMap((r) => [
            { address: AAVE_ORACLE, abi: aaveOracleAbi, functionName: "getReservePrice", args: [r.reserveId] } as const,
            { address: r.token, abi: erc20Abi, functionName: "balanceOf", args: [who] } as const,
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserSuppliedAssets", args: [r.reserveId, who] } as const,
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserReserveStatus", args: [r.reserveId, who] } as const,
          ]),
        });
        const glob = await publicClient.multicall({
          allowFailure: false,
          contracts: [
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [who] },
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserTotalDebt", args: [USDC_RESERVE.reserveId, who] },
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getReserveSuppliedAssets", args: [USDC_RESERVE.reserveId] },
            { address: AAVE_SPOKE, abi: spokeAbi, functionName: "getReserveTotalDebt", args: [USDC_RESERVE.reserveId] },
          ],
        });
        const api = await fetch("/api/aave/markets")
          .then((r) => (r.ok ? r.json() : undefined))
          .catch(() => undefined);
        if (dead) return;
        const at = (i: number) => per[i] as unknown;
        setRows(
          STOCK_RESERVES.map((reserve, i) => ({
            reserve,
            price: Number(at(i * 4) as bigint) / 1e8,
            wallet: account ? (at(i * 4 + 1) as bigint) : 0n,
            supplied: account ? (at(i * 4 + 2) as bigint) : 0n,
            usingAsCollateral: account ? (at(i * 4 + 3) as readonly [boolean, boolean])[0] : false,
          })),
        );
        const a = glob[0] as unknown as readonly bigint[];
        const debtRaw = glob[1] as unknown as bigint;
        const usdcSupplied = glob[2] as unknown as bigint;
        const usdcBorrowed = glob[3] as unknown as bigint;
        const debtUsd = account ? Number(a[4]) / RAY / VALUE_SCALE : 0;
        setAcct({
          collateralUsd: account ? Number(a[3]) / VALUE_SCALE : 0,
          avgCollateralFactor: account ? Number(a[1]) / 1e18 : 0,
          debtUsd,
          debtRaw: account ? debtRaw : 0n,
          health: debtUsd > 0 ? Number(a[2]) / 1e18 : Infinity,
        });
        const apiRows = (api?.reserves ?? []) as { symbol: string; collateralFactor: number; borrowApy: number; borrowable: number }[];
        const usdc = apiRows.find((r) => r.symbol === "USDC");
        setMarket({
          usdcAvailable: usdc?.borrowable ?? Math.max(0, Number(usdcSupplied - usdcBorrowed) / 1e6),
          borrowApy: usdc?.borrowApy,
          // A factor of 0 means Aave turned the stock off as collateral: keep it, never fall back to the launch value.
          factors: Object.fromEntries(apiRows.map((r) => [r.symbol, r.collateralFactor])),
        });
        setLoadError(undefined);
      } catch (e) {
        if (!dead) setLoadError(shortError(e));
      }
    })();
    return () => {
      dead = true;
    };
  }, [account, tick]);

  const send = useCallback(
    async (calls: SendCall[], attestNonUS: boolean, atomicOnly = false) => {
      setError(undefined);
      setHashes([]);
      const out: Hash[] = [];
      let plan: SendCall[] = calls;
      try {
        if (!account) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        if (!attestNonUS) throw new Error("Please confirm you are not a US person");
        const geo = await fetch("/api/geo").then((r) => r.json()).catch(() => ({}));
        if (geo?.tradingBlocked) throw new Error("Borrowing is not available in your region.");
        const suffix = requireDataSuffix();
        for (const c of calls) if (!c.checked) assertSafe(c, account);
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });

        const caps = await getBaseCapabilities(walletClient, account);
        if (caps.atomic && calls.length > 1) {
          setStatus("confirming");
          setStep("Confirm in your wallet");
          const { id } = await walletClient.sendCalls({
            account,
            chain: base,
            forceAtomic: true,
            calls: calls.map((c) => ({ to: c.to, value: 0n, data: caps.dataSuffix ? c.data : withBuilderCode(c.data) })),
            capabilities: sendCallsCapabilities(caps, suffix),
          });
          setStatus("pending");
          setStep("Waiting for Base confirmation");
          const st = await walletClient.waitForCallsStatus({ id, timeout: 120_000 });
          out.push(...new Set((st.receipts ?? []).map((r) => r.transactionHash)));
          if (st.status !== "success") throw new Error(`Transaction reverted (status ${st.statusCode}). Nothing moved.`);
        } else {
          // Loop and Close are only safe all-or-nothing: one by one, a failed step could leave a fee paid or a loan half closed.
          // Loop and Close in a wallet that confirms one by one: every step is a normal loan state (Aave checks health
          // on each borrow and withdraw), and the Stock Port fee is taken last, so stopping halfway never costs the fee.
          const ordered = atomicOnly ? [...calls.filter((c) => c.label !== "Stock Port fee"), ...calls.filter((c) => c.label === "Stock Port fee")] : calls;
          // Approvals become gasless signatures and pool calls share one transaction, then the whole plan is simulated.
          setStatus("confirming");
          plan = await compressCalls(walletClient, account, ordered, (t) => setStep(t));
          setStep("Simulating on Base");
          const bad = await simulatePlan(account, plan);
          if (bad) throw new Error(`Simulation says "${bad}" would fail, so nothing was sent. Refresh and try again.`);
          for (const [i, c] of plan.entries()) {
            setStatus("confirming");
            setStep(`${bad === null ? "Simulated \u2713 " : ""}Step ${i + 1} of ${plan.length}: ${c.label}. Confirm in wallet`);
            const hash = await walletClient.sendTransaction({ account, chain: base, to: c.to, data: withBuilderCode(c.data) });
            out.push(hash);
            setHashes([...out]);
            setStatus("pending");
            setStep(`${c.label}: waiting for confirmation`);
            const r = await publicClient.waitForTransactionReceipt({ hash });
            if (r.status !== "success") throw new Error(`${c.label} reverted (${hash}).`);
          }
        }
        setHashes(out);
        reportTxs(out);
        setStatus("success");
        setStep(undefined);
        refreshSoon(refresh);
        return out;
      } catch (e) {
        setStep(undefined);
        // Some txs already went through (one-by-one wallets): say so, keep their links, refresh balances.
        const sent = out.length;
        if (sent > 0) {
          setStatus("error");
          setError(
            atomicOnly
              ? `Stopped after ${sent} of ${plan.length} steps. Your loan is open and any borrowed USDC is in your wallet. Repay it below, or close the position.`
              : `Stopped after ${sent} of ${plan.length} steps (${plan[sent]?.label ?? "next step"} didn't go through). The first ${sent} are done onchain: check your wallet below before trying again.`,
          );
          refreshSoon(refresh);
          return;
        }
        setStatus(isUserRejection(e) ? "idle" : "error");
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [signer, account, refresh],
  );

  /**
   * Deposit `deposit` (raw stock) and borrow `amount` (raw USDC). Either can be 0.
   * `guardFund` (raw USDC, part of `amount`): also park it in Loan Guard in the same confirmation, arming the guard
   * with the Balanced preset if it is off.
   */
  const borrow = useCallback(
    async (row: StockRow, deposit: bigint, amount: bigint, attestNonUS: boolean, guardFund = 0n) => {
      if (!account || !acct || !market) return;
      setError(undefined);
      const r = row.reserve;
      const cf = market.factors[r.symbol] ?? r.collateralFactor;
      const addColl = (Number(deposit) / 1e8) * row.price;
      // Stock already deposited but not switched on as collateral counts once we switch it on.
      const idle = row.usingAsCollateral ? 0 : (Number(row.supplied) / 1e8) * row.price;
      const addDebt = Number(amount) / 1e6;
      if (deposit > row.wallet) return setError(`You don't hold that much ${r.symbol}.`);
      // Trading halt and corporate-action check: no new deposits or loans on a halted stock or one about to split.
      const action = await corpActionBlock([{ symbol: r.symbol, token: r.token }]);
      if (action) return setError(action);
      if (addDebt > market.usdcAvailable) return setError("Not enough USDC left to borrow on Aave right now. Try a smaller amount.");
      const floor = minHealthNow();
      if (addDebt > 0 && healthAfter(acct, addColl + idle, cf, addDebt) < floor) {
        return setError(`That would leave your health under ${floor}${floor > MIN_HEALTH ? " (the market-closed limit)" : ""}. Borrow less or add more stock.`);
      }
      const calls: SendCall[] = [];
      if (deposit > 0n) {
        const allowance = await publicClient.readContract({ address: r.token, abi: erc20Abi, functionName: "allowance", args: [account, AAVE_SPOKE] });
        if (allowance < deposit) {
          calls.push({ to: r.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, deposit] }), label: `Approve ${r.symbol}` });
        }
        calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "supply", args: [r.reserveId, deposit, account] }), label: `Deposit ${r.symbol}` });
      }
      if (!row.usingAsCollateral && (deposit > 0n || row.supplied > 0n)) {
        calls.push({
          to: AAVE_SPOKE,
          data: encodeFunctionData({ abi: spokeAbi, functionName: "setUsingAsCollateral", args: [r.reserveId, true, account] }),
          label: `Use ${r.symbol} as collateral`,
        });
      }
      if (amount > 0n) {
        calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "borrow", args: [USDC_RESERVE.reserveId, amount, account] }), label: "Borrow USDC" });
      }
      if (LOAN_GUARD && guardFund > 0n && guardFund <= amount) calls.push(...(await guardCalls(account, guardFund, r.symbol)));
      if (!calls.length) return;
      return send(calls, attestNonUS);
    },
    [account, acct, market, send],
  );

  /**
   * Buy a stock (or a whole basket) with `spend` USDC, deposit it on Aave and borrow `amount` USDC.
   * Aerodrome only, so each buy has a known minimum out; that minimum is what gets deposited.
   */
  const buyAndBorrow = useCallback(
    async (p: { stock?: string; basketId?: string; spend: bigint; amount: bigint; slippageBps: number; attestNonUS: boolean }) => {
      if (!account || !acct || !market || !rows) return;
      setError(undefined);
      try {
        if (!p.attestNonUS) throw new Error("Please confirm you are not a US person");
        setStatus("confirming");
        setStep("Getting a price from Aerodrome");
        const res = await fetch("/api/swap/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            taker: account,
            usdcAmount: formatUnits(p.spend, 6),
            attestNonUS: true,
            slippageBps: p.slippageBps,
            provider: "aerodrome",
            stock: p.stock,
            basketId: p.stock ? undefined : p.basketId,
          }),
        });
        const q = (await res.json()) as PortQuote & { error?: string; message?: string };
        if (res.status === 451) throw new Error("Trading is not available in your region.");
        if (!res.ok) throw new Error(q.message ?? q.error ?? "Quote failed");
        if (q.provider !== "aerodrome") throw new Error("Only the Aerodrome route can be used for Buy and borrow.");
        checkApproval(q.provider, q.approval, p.spend);
        for (const c of q.calls) checkSwapCall(q.provider, c, account);
        // Deposit what the checked swap calldata guarantees, not what the quote says, and spend exactly `spend`.
        const swaps = q.calls.flatMap((c) => decodeRouterSwaps(c.data));
        if (swaps.reduce((t, x) => t + x.amountIn, 0n) !== p.spend) throw new Error("Stopped for your safety: the swaps don't add up to what you're spending.");
        const minOf = (token: Address) => swaps.filter((x) => isAddressEqual(x.tokenOut, token)).reduce((t, x) => t + x.amountOutMinimum, 0n);

        const usdc = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [account] });
        if (usdc < p.spend) throw new Error("Not enough USDC in your wallet.");

        // Collateral we can count on: each leg's guaranteed minimum, on Aave stocks only.
        const legs = q.legs.map((l) => {
          const row = rows.find((r) => r.reserve.symbol === l.symbol);
          return { l, row, min: row ? minOf(row.reserve.token) : 0n };
        });
        if (legs.some((x) => !x.row || x.min === 0n)) throw new Error("One of these stocks can't be used as collateral on Aave.");
        // Every swap must buy one of the listed legs, each listed once, so no USDC goes somewhere unchecked.
        if (new Set(q.legs.map((l) => l.symbol)).size !== q.legs.length) throw new Error("Stopped for your safety: the quote listed a stock twice.");
        if (p.stock && (q.legs.length !== 1 || q.legs[0].symbol !== p.stock)) throw new Error("Stopped for your safety: the quote is for a different stock.");
        if (swaps.some((x) => !legs.some((l) => isAddressEqual(l.row!.reserve.token, x.tokenOut)))) {
          throw new Error("Stopped for your safety: a swap buys a token you didn't pick.");
        }
        // Share price check: each buy's guaranteed minimum must be close to what the spend buys at the reference price (NAV).
        // On weekends NAV is frozen, so this also stops buying far above the last close.
        const spentOf = (token: Address) => swaps.filter((x) => isAddressEqual(x.tokenOut, token)).reduce((t, x) => t + x.amountIn, 0n);
        const tolerance = p.slippageBps / 1e4 + NAV_DRIFT_MAX_PCT / 100;
        for (const x of legs) {
          const spentUsd = Number(spentOf(x.row!.reserve.token)) / 1e6;
          if (x.row!.price <= 0) throw new Error(`No reference price for ${x.l.symbol} right now. Try again later.`);
          const fair = spentUsd / x.row!.price;
          if (Number(x.min) / 1e8 < fair * (1 - tolerance)) {
            throw new Error(`Stopped for your safety: the ${x.l.symbol} buy pays too far above its reference price. Try again later or spend less.`);
          }
        }
        // Count each leg at the lower of its reference value and the USDC actually spent on it, so a frozen weekend
        // price can never make new collateral look worth more than you paid.
        const addWeighted = legs.reduce((sum, x) => {
          const atNav = (Number(x.min) / 1e8) * x.row!.price;
          const paid = Number(spentOf(x.row!.reserve.token)) / 1e6;
          return sum + Math.min(atNav, paid) * (market.factors[x.l.symbol] ?? x.row!.reserve.collateralFactor);
        }, 0);
        const addDebt = Number(p.amount) / 1e6;
        if (addDebt > market.usdcAvailable) throw new Error("Not enough USDC left to borrow on Aave right now. Try a smaller amount.");
        const floor = minHealthNow();
        if (addDebt > 0 && healthAfter(acct, addWeighted, 1, addDebt) < floor) {
          throw new Error(`That would leave your health under ${floor}${floor > MIN_HEALTH ? " (the market-closed limit)" : ""}. Borrow less or buy more.`);
        }

        const calls: SendCall[] = [];
        if (q.approval) {
          const allowance = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, q.approval.spender] });
          if (allowance < BigInt(q.approval.amount)) {
            calls.push({
              to: USDC_BASE,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [q.approval.spender, BigInt(q.approval.amount)] }),
              label: "Approve USDC",
              checked: true,
            });
          }
        }
        for (const c of q.calls) calls.push({ to: c.to, data: c.data, label: c.label, checked: true });
        for (const { row, min } of legs) {
          const r = row!.reserve;
          calls.push({ to: r.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, min] }), label: `Approve ${r.symbol}` });
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "supply", args: [r.reserveId, min, account] }), label: `Deposit ${r.symbol}` });
          if (!row!.usingAsCollateral) {
            calls.push({
              to: AAVE_SPOKE,
              data: encodeFunctionData({ abi: spokeAbi, functionName: "setUsingAsCollateral", args: [r.reserveId, true, account] }),
              label: `Use ${r.symbol} as collateral`,
            });
          }
        }
        if (p.amount > 0n) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "borrow", args: [USDC_RESERVE.reserveId, p.amount, account] }), label: "Borrow USDC" });
        }
        return send(calls, p.attestNonUS);
      } catch (e) {
        setStatus(isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [account, acct, market, rows, send],
  );

  /**
   * Leverage: go `levBps`/10000 x long one Aave stock with `margin` USDC, in one confirmation.
   * [approve USDC to Aerodrome, Stock Port fee (0.3% of the position) to the fee wallet, buy with the rest of the margin,
   *  deposit it, use it as collateral, borrow (levBps - 1x) x margin, buy more with it, deposit that too].
   * `guard` (raw USDC): borrow this much more and park it in Loan Guard in the same confirmation.
   * Every buy deposits its guaranteed minimum; the health check counts each buy at the lower of NAV and what was paid.
   */
  const leverage = useCallback(
    async (p: { stock: string; margin: bigint; levBps: bigint; guard: bigint; slippageBps: number; attestNonUS: boolean }) => {
      if (!account || !acct || !market || !rows) return;
      setError(undefined);
      try {
        if (!p.attestNonUS) throw new Error("Please confirm you are not a US person");
        const row = rows.find((r) => r.reserve.symbol === p.stock);
        if (!row) throw new Error("This stock can't be used as collateral on Aave.");
        const r = row.reserve;
        const debt = (p.margin * (p.levBps - 10_000n)) / 10_000n;
        if (p.levBps !== 15_000n && p.levBps !== 20_000n) throw new Error("Pick 1.5x or 2x.");
        if (debt <= 0n) throw new Error("Pick 1.5x or 2x.");
        const fee = FEE_WALLET ? ((p.margin + debt) * LEVERAGE_FEE_BPS) / 10_000n : 0n;
        const first = p.margin - fee;

        const usdc = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [account] });
        if (usdc < p.margin) throw new Error("Not enough USDC in your wallet.");
        if (Number(debt + p.guard) / 1e6 > market.usdcAvailable) throw new Error("Not enough USDC left to borrow on Aave right now. Try a smaller amount.");

        setStatus("confirming");
        setStep("Getting prices from Aerodrome");
        const quote = async (amount: bigint) => {
          const res = await fetch("/api/swap/quote", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ taker: account, usdcAmount: formatUnits(amount, 6), attestNonUS: true, slippageBps: p.slippageBps, provider: "aerodrome", stock: p.stock }),
          });
          const q = (await res.json()) as PortQuote & { error?: string; message?: string };
          if (res.status === 451) throw new Error("Trading is not available in your region.");
          if (!res.ok) throw new Error(q.message ?? q.error ?? "Quote failed");
          if (q.provider !== "aerodrome") throw new Error("Only the Aerodrome route can be used for leverage.");
          checkApproval(q.provider, q.approval, amount);
          for (const c of q.calls) checkSwapCall(q.provider, c, account);
          const swaps = q.calls.flatMap((c) => decodeRouterSwaps(c.data));
          if (swaps.reduce((t, x) => t + x.amountIn, 0n) !== amount) throw new Error("Stopped for your safety: the swaps don't add up to what you're spending.");
          if (swaps.some((x) => !isAddressEqual(x.tokenOut, r.token))) throw new Error("Stopped for your safety: a swap buys a token you didn't pick.");
          const min = swaps.reduce((t, x) => t + x.amountOutMinimum, 0n);
          // Price check: the guaranteed minimum must be close to what `amount` buys at NAV.
          const fair = Number(amount) / 1e6 / row.price;
          if (row.price <= 0 || Number(min) / 1e8 < fair * (1 - (p.slippageBps / 1e4 + NAV_DRIFT_MAX_PCT / 100))) {
            throw new Error(`Stopped for your safety: the ${p.stock} buy pays too far above its reference price. Try again later or go smaller.`);
          }
          return { q, min };
        };
        const cf = market.factors[r.symbol] ?? r.collateralFactor;
        // Counted value of a buy: the lower of NAV and what was paid, times the Max LTV.
        const counted = (min: bigint, paid: bigint) => Math.min((Number(min) / 1e8) * row.price, Number(paid) / 1e6) * cf;
        const a = await quote(first);
        // Aave checks health on every borrow, so the loan is taken in rounds: each borrow stays inside 90% of
        // what the stock deposited so far allows, buys more, deposits it, and frees room for the next round.
        let weighted = acct.collateralUsd * acct.avgCollateralFactor + counted(a.min, first);
        let owed = acct.debtUsd;
        let left = debt;
        const loops: { amount: bigint; q: PortQuote; min: bigint }[] = [];
        for (let i = 0; i < 6 && left >= 1_000_000n; i++) {
          const room = BigInt(Math.floor((weighted * 0.9 - owed) * 1e6));
          let amount = left < room ? left : room;
          if (amount < 1_000_000n) throw new Error("Too much leverage for this stock. Try 1.5x.");
          if (left - amount > 0n && left - amount < 1_000_000n) amount = left; // no leg under $1
          if (amount > room) amount = room;
          setStep(`Getting prices from Aerodrome (loop ${i + 1})`);
          const x = await quote(amount);
          loops.push({ amount, q: x.q, min: x.min });
          weighted += counted(x.min, amount);
          owed += Number(amount) / 1e6;
          left -= amount;
        }
        const borrowed = debt - left;
        if (left * 10n > debt) throw new Error("Too much leverage for this stock. Try 1.5x.");

        const floor = minHealthNow();
        if (healthAfter(acct, weighted - acct.collateralUsd * acct.avgCollateralFactor, 1, Number(borrowed + p.guard) / 1e6) < floor) {
          throw new Error(
            floor > MIN_HEALTH
              ? "Too much leverage while the US market is closed. Try 1.5x, or turn off the Loan Guard reserve."
              : "Too much leverage for this stock. Try 1.5x, or turn off the Loan Guard reserve.",
          );
        }

        const calls: SendCall[] = [];
        const spendUsdc = first + borrowed;
        // Approve exactly what the buys spend, only to the pinned Aerodrome router (never a spender taken from the quote).
        const routerAllowance = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, AERODROME_ROUTER] });
        if (routerAllowance < spendUsdc) {
          calls.push({ to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AERODROME_ROUTER, spendUsdc] }), label: "Approve USDC", checked: true });
        }
        if (fee > 0n && FEE_WALLET) {
          calls.push({ to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [FEE_WALLET, fee] }), label: "Stock Port fee", checked: true });
        }
        const deposit = (min: bigint) => [
          { to: r.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, min] }), label: `Approve ${r.symbol}` },
          { to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "supply", args: [r.reserveId, min, account] }), label: `Deposit ${r.symbol}` },
        ];
        for (const c of a.q.calls) calls.push({ to: c.to, data: c.data, label: `Buy ${r.symbol}`, checked: true });
        calls.push(...deposit(a.min));
        if (!row.usingAsCollateral) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "setUsingAsCollateral", args: [r.reserveId, true, account] }), label: `Use ${r.symbol} as collateral` });
        }
        for (const l of loops) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "borrow", args: [USDC_RESERVE.reserveId, l.amount, account] }), label: "Borrow USDC" });
          for (const c of l.q.calls) calls.push({ to: c.to, data: c.data, label: `Buy more ${r.symbol}`, checked: true });
          calls.push(...deposit(l.min));
        }
        if (p.guard > 0n && LOAN_GUARD) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "borrow", args: [USDC_RESERVE.reserveId, p.guard, account] }), label: "Borrow USDC for Loan Guard" });
        }
        if (p.guard > 0n) calls.push(...(await guardCalls(account, p.guard, r.symbol)));
        return send(calls, p.attestNonUS, true);
      } catch (e) {
        setStatus(isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [account, acct, market, rows, send],
  );

  /** Repay all USDC debt, then withdraw this stock. */
  /**
   * Close position: pay off the whole loan with the stock itself, in one confirmation. Each round
   * withdraws as much stock as Aave allows (health stays above 1 with a 10% margin), sells it on
   * Aerodrome for at least the Chainlink price minus slippage, and repays with that guaranteed
   * minimum. When the loan is gone, the rest of the stock comes back to the wallet. If a sell fills
   * worse than its minimum, the whole bundle reverts and nothing moves.
   */
  const closePosition = useCallback(
    async (row: StockRow, slippageBps: number, attestNonUS: boolean) => {
      if (!account || !acct || !market) return;
      setError(undefined);
      try {
        if (!attestNonUS) throw new Error("Please confirm you are not a US person");
        if (acct.debtRaw <= 0n) throw new Error("There is no loan to close.");
        if (row.supplied <= 0n || !row.usingAsCollateral) throw new Error(`No ${row.reserve.symbol} deposited as collateral.`);
        const r = row.reserve;
        const cf = market.factors[r.symbol] ?? r.collateralFactor;
        if (row.price <= 0 || cf <= 0) throw new Error(`No price for ${r.symbol} right now.`);
        setStatus("confirming");
        setStep("Planning the close");

        const repayTotal = acct.debtRaw + (acct.debtRaw * REPAY_BUFFER_BPS) / 10_000n + REPAY_BUFFER_MIN;
        const keep = 1 - slippageBps / 10_000 - 0.005; // planning haircut: slippage plus feed drift
        let weighted = acct.collateralUsd * acct.avgCollateralFactor;
        let debtUsd = Number(repayTotal) / 1e6;
        let owed = repayTotal;
        let supplied = row.supplied;
        const rounds: { qty: bigint; repay: bigint; call: SendCall }[] = [];
        for (let i = 0; i < 8 && owed > 0n; i++) {
          const room = ((weighted - debtUsd) / cf) * 0.9; // USD of stock Aave lets us take out now
          if (room <= 0) throw new Error("This loan is too close to liquidation to close with the stock. Repay some USDC first.");
          const need = Number(owed) / 1e6 / keep;
          const sellUsd = Math.min(room, need * 1.002);
          let qty = BigInt(Math.floor((sellUsd / row.price) * 1e8));
          if (qty > supplied) qty = supplied;
          if (qty <= 0n) break;
          const [sell] = await buildAerodromeSells({ legs: [{ symbol: r.symbol, token: r.token, decimals: 8, amountIn: qty }], recipient: account, slippageBps });
          checkSellCall("aerodrome", sell.call, account, [{ token: r.token }]);
          const repay = sell.minUsdc >= owed ? owed : sell.minUsdc;
          if (repay <= 0n) throw new Error("The sell is too small to repay anything.");
          rounds.push({ qty, repay, call: { to: AERODROME_ROUTER, data: sell.call.data, label: `Sell ${r.symbol}`, checked: true } });
          supplied -= qty;
          owed -= repay;
          weighted -= (Number(qty) / 1e8) * row.price * cf;
          debtUsd -= Number(repay) / 1e6;
        }
        if (owed > 0n) throw new Error(`Not enough ${r.symbol} to pay off the whole loan. Repay part of it with USDC first.`);

        const sold = rounds.reduce((t, x) => t + x.qty, 0n);
        const calls: SendCall[] = [
          { to: r.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AERODROME_ROUTER, sold] }), label: `Approve ${r.symbol}`, checked: true },
          { to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, repayTotal] }), label: "Approve USDC" },
        ];
        for (const x of rounds) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "withdraw", args: [r.reserveId, x.qty, account] }), label: `Withdraw ${r.symbol}` });
          calls.push(x.call);
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "repay", args: [USDC_RESERVE.reserveId, x.repay, account] }), label: "Repay USDC" });
        }
        if (supplied > 0n) {
          calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "withdraw", args: [r.reserveId, supplied, account] }), label: `Withdraw ${r.symbol}` });
        }
        return send(calls, attestNonUS, true);
      } catch (e) {
        setStatus(isUserRejection(e) ? "idle" : "error");
        setStep(undefined);
        if (!isUserRejection(e)) setError(shortError(e));
      }
    },
    [account, acct, market, send],
  );

  const repayAndWithdraw = useCallback(
    async (row: StockRow, attestNonUS: boolean) => {
      if (!account || !acct) return;
      setError(undefined);
      const calls: SendCall[] = [];
      if (acct.debtRaw > 0n) {
        const amt = acct.debtRaw + (acct.debtRaw * REPAY_BUFFER_BPS) / 10_000n + REPAY_BUFFER_MIN;
        const usdc = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [account] });
        if (usdc < amt) return setError("Not enough USDC in your wallet to repay the full loan.");
        const allowance = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, AAVE_SPOKE] });
        if (allowance < amt) {
          calls.push({ to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [AAVE_SPOKE, amt] }), label: "Approve USDC" });
        }
        calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokeAbi, functionName: "repay", args: [USDC_RESERVE.reserveId, amt, account] }), label: "Repay USDC" });
      }
      if (row.supplied > 0n) {
        calls.push({
          to: AAVE_SPOKE,
          data: encodeFunctionData({ abi: spokeAbi, functionName: "withdraw", args: [row.reserve.reserveId, row.supplied, account] }),
          label: `Withdraw ${row.reserve.symbol}`,
        });
      }
      if (!calls.length) return;
      return send(calls, attestNonUS);
    },
    [account, acct, send],
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setError(undefined);
    setHashes([]);
  }, []);

  return { rows, acct, market, loadError, borrow, buyAndBorrow, leverage, closePosition, repayAndWithdraw, status, step, error, hashes, reset, refresh, builderCodeConfigured: !!DATA_SUFFIX };
}
