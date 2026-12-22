/** GET /api/v1/loan-risk?within=20: open stock loans by distance to liquidation (paid, lib/paidRoute.ts). */
import { NoAnswer, paidGet, paidOptions } from "@/lib/paidRoute";
import { getAgentReport } from "@/lib/guardAgent";

export const dynamic = "force-dynamic";

async function risk(q: URLSearchParams) {
  const within = q.has("within") ? Number(q.get("within")) : 100;
  if (!(within >= 1 && within <= 100)) throw new NoAnswer("within must be a number from 1 to 100.", 400);
  const r = await getAgentReport();
  if (!r.scanReady) throw new NoAnswer("Loans are still being read from Aave. Try again in 2 minutes.");
  const loans = r.loans
    .map((l) => ({ wallet: l.user, health: Number(l.health.toFixed(3)), fallToLiquidationPct: Number((l.health > 1 ? (1 - 1 / l.health) * 100 : 0).toFixed(1)), debtUsd: Number(l.debtUsd.toFixed(2)), collateral: l.collateral, guarded: l.guarded }))
    .filter((l) => l.fallToLiquidationPct <= within)
    .sort((a, b) => a.fallToLiquidationPct - b.fallToLiquidationPct);
  return { at: new Date(r.at).toISOString(), openLoans: r.loans.length, returned: loans.length, debtUsd: Math.round(loans.reduce((s, l) => s + l.debtUsd, 0)), loans };
}

export const GET = paidGet("risk", risk);
export const OPTIONS = paidOptions;
