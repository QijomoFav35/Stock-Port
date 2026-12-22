/** GET /api/v1/pattern?stock=NVDAc: how a stock closed on past sessions of each kind (paid, lib/paidRoute.ts). */
import { NoAnswer, paidGet, paidOptions } from "@/lib/paidRoute";
import { paidSymbol } from "@/lib/paidInput";
import { allPatterns } from "@/lib/patterns";
import { getCloses } from "@/lib/priceHistory";

export const dynamic = "force-dynamic";
const pct = (x: number) => Number((x * 100).toFixed(2));

async function pattern(q: URLSearchParams) {
  const symbol = paidSymbol(q.get("stock") ?? "");
  const closes = await getCloses(symbol);
  const patterns = allPatterns(closes).map((p) => ({ when: p.when, sessions: p.n, closedHigher: p.up, anyDayHigherPct: Math.round(p.baseUp * 100), medianPct: pct(p.median), middleHalfPct: [pct(p.lo), pct(p.hi)] }));
  if (!patterns.length) throw new NoAnswer(`${symbol} has too few closing prices so far.`);
  return { at: new Date().toISOString(), symbol, lastClose: closes.at(-1)![1], sessions: closes.length, patterns, closes: closes.map(([t, price]) => ({ date: new Date(t * 1000).toISOString().slice(0, 10), price })), note: "Past counts from a small sample, not a forecast." };
}

export const GET = paidGet("pattern", pattern);
export const OPTIONS = paidOptions;
