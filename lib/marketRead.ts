/**
 * Market read: a set of live signal cards, built only from numbers we can show.
 * Sources, all live:
 * - Base onchain: Chainlink reference prices for every tokenized stock (lib/leaderboard.ts, refreshed every 15 min).
 * - Aave: supply rewards and USDC borrow cost from Aave's API (lib/aaveYield.ts, every 5 min).
 * - Crypto Fear & Greed index from alternative.me (free, no key; changes daily, checked every 30 min).
 * - US market clock (lib/marketClock.ts) for the weekend gap.
 * No AI, no price targets, labelled not financial advice.
 */
import { getBasketPulse, type BasketPulse } from "@/lib/basketPulse";
import { marketClosed, untilFlip } from "@/lib/marketClock";
import type { ReadCard } from "@/lib/readCards";

export type MarketRead = { cards: ReadCard[]; asOf: number };

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");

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
  const cards: ReadCard[] = [];
  const sorted = [...baskets].sort((a, b) => b.d7 - a.d7);
  const leader = sorted[0];
  const laggard = sorted[sorted.length - 1];
  const up = baskets.filter((b) => b.d7 > 0).length;
  const n = baskets.length;
  const avg7 = baskets.reduce((s, b) => s + b.d7, 0) / n;

  // 1 · Mood
  const mood = up * 3 >= n * 2 && avg7 > 0 ? "on" : up * 3 <= n ? "off" : "mixed";
  cards.push({
    kind: "mood",
    tone: mood === "on" ? "green" : mood === "off" ? "red" : "white",
    tag: mood === "on" ? "▲ Market mood" : mood === "off" ? "▼ Market mood" : "◆ Market mood",
    headline: mood === "on" ? "Risk on" : mood === "off" ? "Risk off" : "Mixed",
    line:
      mood === "mixed"
        ? `${up} of ${n} baskets are green this week, ${pct(avg7)} on average. No clear trend.`
        : `${up === 1 ? "Only 1" : up} of ${n} baskets ${up === 1 ? "is" : "are"} green this week, ${pct(avg7)} on average.`,
    source: "Onchain prices, live",
    share: `${mood === "on" ? "Risk on" : mood === "off" ? "Risk off" : "Mixed week"} for tokenized stocks on @base: ${up} of ${n} baskets green, ${pct(avg7)} on average over 7 days. Read live on Stock Port.`,
  });

  // 2 · Hottest basket
  const why = leader.read[0]?.split(". ")[0];
  cards.push({
    kind: "hot",
    tone: "blue",
    tag: "Hottest basket",
    headline: `${leader.name} ${pct(leader.d7)}`,
    line: `Leading all baskets over 7 days, and ${pct(leader.d30)} over 30.${why ? ` ${why}.` : ""}`,
    source: "Onchain prices",
    share: `${leader.name} is the hottest tokenized stock basket on @base this week: ${pct(leader.d7)} in 7 days, ${pct(leader.d30)} in 30. Tracked onchain on Stock Port.`,
    cta: { href: `/baskets?basket=${leader.id}`, label: `See ${leader.name}` },
  });

  // 3 · Rotation (only when there is a real gap)
  const spread = leader.d7 - laggard.d7;
  if (spread >= 0.03 && leader.d30 > 0 && leader.id !== laggard.id) {
    cards.push({
      kind: "rotation",
      tone: "yellow",
      tag: "⇄ Rotation signal",
      headline: `${laggard.name} into ${leader.name}`,
      line: `${(spread * 100).toFixed(1)} point gap this week, and ${leader.name} is up over the month too. One tx to switch.`,
      source: "Rule-based, not advice",
      share: `Rotation signal on @base: ${laggard.name} into ${leader.name}. ${(spread * 100).toFixed(1)} point gap this week and ${leader.name} is green on the month too. Rule-based, NFA.`,
      cta: { href: `/baskets?mode=rotate&basket=${leader.id}&from=${laggard.id}`, label: "Rotate now" },
    });
  }

  // 4 · Weekend gap
  const closed = marketClosed(now);
  const hours = Math.max(1, Math.round(untilFlip(now) / 3600_000));
  cards.push({
    kind: "weekend",
    tone: "cerulean",
    tag: "Weekend gap",
    headline: closed ? `Opens in ${hours}h` : `Close in ${hours}h`,
    line: closed
      ? "US markets are closed. Prices can gap at the open. Keep Loan Guard on until then."
      : "US markets shut for the weekend at Friday's close. Prices can gap at the Monday open. Guard your loan first.",
    source: "US market clock",
    share: closed
      ? `US markets reopen in ${hours}h and tokenized stocks can gap at the open. My loan on @base is guarded with Stock Port.`
      : `US markets close in ${hours}h and tokenized stocks can gap by Monday. Guard your loan before the weekend on @base with Stock Port.`,
    cta: { href: "/loan", label: "Guard my loan" },
  });

  // 5 · Fear & Greed
  if (fg) {
    cards.push({
      kind: "fear",
      tone: "white",
      tag: "Fear & Greed",
      headline: `${fg.value} · ${fg.label}`,
      line: fg.value < 45 ? "Crypto traders are scared right now." : fg.value > 55 ? "Crypto traders are greedy right now." : "Crypto traders are on the fence.",
      source: "alternative.me, daily",
      share: `Crypto Fear & Greed is ${fg.value} (${fg.label}). Tokenized stocks on @base, read live on Stock Port.`,
      meter: Math.min(100, Math.max(0, fg.value)),
    });
  }

  // 6 · Earn now
  const earners = baskets.filter((b) => b.earnShare > 0).sort((a, b) => b.earnApy / b.earnShare - a.earnApy / a.earnShare);
  const e: BasketPulse | undefined = earners[0];
  if (e && e.earnApy > 0) {
    const apy = e.earnApy / e.earnShare;
    cards.push({
      kind: "earn",
      tone: "lime",
      tag: "$ Earn now",
      headline: `${(apy * 100).toFixed(1)}% a year`,
      line: `Supply ${e.name} on Aave and earn USDC on top of the price move${e.earnShare < 0.99 ? ` (on ${Math.round(e.earnShare * 100)}% of the basket)` : ""}.${e.earnEnds ? ` Round ends ${day(e.earnEnds)}.` : ""}`,
      source: "Aave, live",
      share: `Supplying ${e.name} on Aave pays about ${(apy * 100).toFixed(1)}% a year in USDC right now, on top of the price move. Tokenized stocks on @base via Stock Port. NFA.`,
    });
  }

  return { cards, asOf };
}

export async function getReadCard(kind: string): Promise<{ card: ReadCard; asOf: number } | undefined> {
  const r = await getMarketRead().catch(() => undefined);
  const card = r?.cards.find((c) => c.kind === kind);
  return card && r ? { card, asOf: r.asOf } : undefined;
}
