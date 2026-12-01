/**
 * Market read: a short, data-driven thesis for the week, built only from numbers we can show.
 * - Mood: how many baskets are up over 7 days, plus the crypto Fear & Greed index (alternative.me, free, no key).
 * - Leader and laggard: best and worst basket over 7 days, with their 30 day trend.
 * - Rotation idea: only when the gap between leader and laggard is wide and the leader's month is also positive.
 * - Weekend: US markets close Friday 20:00 UTC, and prices can gap at the Monday open.
 * No AI, no price targets, labelled not financial advice.
 */
import { getBasketPulse, type BasketPulse } from "@/lib/basketPulse";
import { marketClosed, untilFlip } from "@/lib/marketClock";

export type MarketRead = {
  mood: "Risk on" | "Mixed" | "Risk off";
  up: number;
  of: number;
  avg7: number;
  fearGreed?: { value: number; label: string };
  leader: Pick<BasketPulse, "id" | "name" | "d7" | "d30">;
  laggard: Pick<BasketPulse, "id" | "name" | "d7" | "d30">;
  rotate?: { from: string; fromName: string; to: string; toName: string; spread: number };
  bestEarn?: { id: string; name: string; apy: number };
  weekend: { closed: boolean; hours: number };
  lines: string[];
  asOf: number;
};

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;

let fgCache: { at: number; v?: { value: number; label: string } } | undefined;
async function fearGreed(): Promise<{ value: number; label: string } | undefined> {
  if (fgCache && Date.now() - fgCache.at < 30 * 60_000) return fgCache.v;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch("https://api.alternative.me/fng/?limit=1", { signal: ctl.signal, cache: "no-store" });
    clearTimeout(t);
    const j = (await r.json()) as { data?: { value?: string; value_classification?: string }[] };
    const d = j.data?.[0];
    const value = Number(d?.value);
    const v = Number.isFinite(value) && d?.value_classification ? { value, label: d.value_classification } : undefined;
    fgCache = { at: Date.now(), v };
    return v;
  } catch {
    fgCache = { at: Date.now(), v: undefined };
    return undefined;
  }
}

export async function getMarketRead(now = Date.now()): Promise<MarketRead | undefined> {
  const [{ baskets, asOf }, fg] = await Promise.all([getBasketPulse(), fearGreed()]);
  if (baskets.length < 2) return undefined;
  const sorted = [...baskets].sort((a, b) => b.d7 - a.d7);
  const leader = sorted[0];
  const laggard = sorted[sorted.length - 1];
  const up = baskets.filter((b) => b.d7 > 0).length;
  const avg7 = baskets.reduce((s, b) => s + b.d7, 0) / baskets.length;
  const mood: MarketRead["mood"] = up * 3 >= baskets.length * 2 && avg7 > 0 ? "Risk on" : up * 3 <= baskets.length ? "Risk off" : "Mixed";
  const spread = leader.d7 - laggard.d7;
  const rotate =
    spread >= 0.03 && leader.d30 > 0 && leader.id !== laggard.id
      ? { from: laggard.id, fromName: laggard.name, to: leader.id, toName: leader.name, spread }
      : undefined;
  const earners = baskets.filter((b) => b.earnShare > 0).map((b) => ({ id: b.id, name: b.name, apy: b.earnApy }));
  const bestEarn = earners.sort((a, b) => b.apy - a.apy)[0];
  const closed = marketClosed(now);
  const hours = Math.round(untilFlip(now) / 3600_000);

  const lines: string[] = [];
  lines.push(
    `${up} of ${baskets.length} baskets are up this week, ${pct(avg7)} on average.` +
      (fg ? ` Crypto Fear & Greed reads ${fg.value} (${fg.label}).` : ""),
  );
  lines.push(`${leader.name} leads at ${pct(leader.d7)} (30 days ${pct(leader.d30)}). ${laggard.name} trails at ${pct(laggard.d7)}.`);
  lines.push(
    rotate
      ? `Momentum idea: rotate from ${laggard.name} to ${leader.name}. The gap between them is ${(spread * 100).toFixed(1)} points this week, and ${leader.name} is up over 30 days too.`
      : `No clear rotation: the baskets moved within ${(spread * 100).toFixed(1)} points of each other, or the leader's month is still red.`,
  );
  if (bestEarn && bestEarn.apy > 0) lines.push(`${bestEarn.name} earns the most on Aave right now, about ${(bestEarn.apy * 100).toFixed(1)}% a year in USDC on the whole basket.`);
  lines.push(
    closed
      ? `US markets are closed. They reopen in about ${hours} hours, and prices can gap at the open. If you have a loan, keep Loan Guard on.`
      : hours <= 48
        ? `US markets close in about ${hours} hours for the weekend, and prices can gap by Monday. If you have a loan, turn on Loan Guard before then.`
        : `US markets are open. The next weekend close is in about ${hours} hours.`,
  );

  const pick = (b: BasketPulse) => ({ id: b.id, name: b.name, d7: b.d7, d30: b.d30 });
  return { mood, up, of: baskets.length, avg7, fearGreed: fg, leader: pick(leader), laggard: pick(laggard), rotate, bestEarn, weekend: { closed, hours }, lines, asOf };
}
