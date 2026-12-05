/**
 * Loan Safety Score: how far a wallet's stocks can fall before its Aave V4 loan is liquidated, with and without
 * its Loan Guard reserve, computed from Aave and LoanGuardV2 reads.
 */
import type { Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { AAVE_SPOKE, RAY, VALUE_SCALE, spokeAbi } from "@/lib/aave";
import { GIVER, LOAN_GUARD, loanGuardAbi, positionManagerAbi } from "@/lib/loanGuard";
import { marketClosed } from "@/lib/marketClock";

export const GRADES = ["No loan", "Safe", "Watch", "At risk"] as const;

export type SafetyScore = {
  grade: (typeof GRADES)[number];
  marketClosed: boolean;
  guardArmed: boolean;
  health: number | null;
  healthWithGuard: number | null;
  /** Percent drop in all collateral before liquidation. */
  dropBufferPct: number;
  dropBufferWithGuardPct: number;
  reserveUsd: number;
  debtUsd: number;
  source: "computed";
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const buffer = (h: number) => (h <= 1 ? 0 : r2((1 - 1 / h) * 100));
const grade = (pct: number) => (pct >= 25 ? 1 : pct >= 12 ? 2 : 3);

export async function getSafetyScore(wallet: Address): Promise<SafetyScore> {
  const [acct, g, giverOk] = await Promise.all([
    publicClient.readContract({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [wallet] }),
    LOAN_GUARD ? publicClient.readContract({ address: LOAN_GUARD, abi: loanGuardAbi, functionName: "guards", args: [wallet] }) : undefined,
    publicClient.readContract({ address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [wallet, GIVER] }),
  ]);
  const debtUsd = Number(acct[4]) / RAY / VALUE_SCALE;
  const reserveUsd = g ? Number(g[0]) / 1e6 : 0;
  const guardArmed = !!g && g[1] > 0n && g[0] >= 1_000_000n && giverOk;
  const closed = marketClosed(Date.now());
  if (debtUsd <= 0) {
    return { grade: "No loan", marketClosed: closed, guardArmed, health: null, healthWithGuard: null, dropBufferPct: 100, dropBufferWithGuardPct: 100, reserveUsd, debtUsd: 0, source: "computed" };
  }
  const health = Number(acct[2]) / 1e18;
  // The guard only helps a gap if it acts before it, so it counts only
  // when health is already under the trigger that applies now, and only up to the user's target.
  const trigger = g ? Number(closed && g[3] > 0n ? g[3] : g[1]) / 1e18 : 0;
  const target = g ? Number(g[2]) / 1e18 : 0;
  let healthWithGuard = health;
  if (guardArmed && health < trigger) {
    const h = Math.min((health * debtUsd) / (debtUsd - Math.min(reserveUsd, debtUsd * 0.99)), target);
    if (h > health) healthWithGuard = h;
  }
  const dropBufferPct = buffer(health);
  const dropBufferWithGuardPct = buffer(healthWithGuard);
  return {
    grade: GRADES[grade(guardArmed ? dropBufferWithGuardPct : dropBufferPct)],
    marketClosed: closed,
    guardArmed,
    health: r2(health),
    healthWithGuard: r2(healthWithGuard),
    dropBufferPct,
    dropBufferWithGuardPct,
    reserveUsd,
    debtUsd: r2(debtUsd),
    source: "computed",
  };
}
