/**
 * Loan Guard weekend drift watches: for each stock a wallet borrows against, its deepest USDC pool and the NAV
 * feed Aave reads. LoanGuardV2 compares the pool's 30-minute price with the frozen NAV over the weekend and can
 * repay early when the gap passes the user's drift setting.
 */
import { encodeFunctionData, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { AAVE_SPOKE, STOCK_RESERVES, spokeAbi } from "@/lib/aave";
import { STOCK_FEEDS, findDeepestPool } from "@/lib/aerodrome";
import { LOAN_GUARD, loanGuardAbi } from "@/lib/loanGuard";

export type GuardWatch = { pool: Address; feed: Address };
/** Early weekend repay arms when a pool trades this far under its frozen NAV (bps). */
export const DEFAULT_DRIFT_BPS = 500n;
const MAX_WATCHES = 4;

/** Up to four watches, for the wallet's largest stock collateral first. Stocks without a pool or feed are skipped. */
export async function guardWatches(account: Address, include: string[] = []): Promise<GuardWatch[]> {
  const supplied = await publicClient.multicall({
    allowFailure: true,
    contracts: STOCK_RESERVES.map((r) => ({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserSuppliedAssets", args: [r.reserveId, account] }) as const),
  });
  const held = STOCK_RESERVES.map((r, i) => ({ r, amt: supplied[i].status === "success" ? (supplied[i].result as bigint) : 0n }))
    .filter((x) => (x.amt > 0n || include.includes(x.r.symbol)) && STOCK_FEEDS[x.r.symbol])
    .sort((a, b) => (b.amt > a.amt ? 1 : -1))
    .slice(0, MAX_WATCHES);
  const picks = await Promise.all(held.map((x) => findDeepestPool(x.r.token).catch(() => undefined)));
  return held.flatMap((x, i) => (picks[i] ? [{ pool: picks[i]!.pool, feed: STOCK_FEEDS[x.r.symbol] }] : []));
}

/** The setWatches call for the wallet's current collateral, or undefined when there is nothing to watch. */
export async function setWatchesCall(account: Address, include: string[] = []) {
  if (!LOAN_GUARD) return undefined;
  // Only LoanGuardV2 has watches: on the v1 contract this read reverts and the arm flow stays as it was.
  const isV2 = await publicClient
    .readContract({ address: LOAN_GUARD, abi: loanGuardAbi, functionName: "driftBps", args: [account] })
    .then(() => true, () => false);
  if (!isV2) return undefined;
  const list = await guardWatches(account, include).catch(() => []);
  if (list.length === 0) return undefined;
  return {
    to: LOAN_GUARD,
    data: encodeFunctionData({ abi: loanGuardAbi, functionName: "setWatches", args: [list, DEFAULT_DRIFT_BPS] }),
    label: "Watch your stocks over the weekend",
  };
}
