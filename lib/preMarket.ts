/**
 * What moves before the US open. From 4:00 to 9:30 New York time every stock's live pre-market price is compared with its
 * last closing price, both per share.
 */
import type { Address } from "viem";
import { UNIVERSE } from "@/lib/baskets";
import { corpActionStatuses } from "@/lib/corporateActions";
import { companyName, ticker } from "@/lib/insights";
import { nextOpen, pastCloses, sessionAt } from "@/lib/marketSession";
import { getPerpMarkets, perpCandles } from "@/lib/perpMarkets";
import { getCloses } from "@/lib/priceHistory";
import type { ReadCard } from "@/lib/readCards";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";

const HOUR = 3_600;
const closes = new Map<string, { of: number; price: number }>();

/** Shares per token, from Coinbase's contract. The Chainlink price is per token, the live one per share. */
async function multipliers(): Promise<Map<string, number>> {
  const tokens = (await listTokenizedStocks()).filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
  const all = await corpActionStatuses(tokens.map((t) => ({ symbol: t.symbol, token: t.contract_address as Address })));
  return new Map(all.flatMap((c) => (c.multiplier ? [[c.symbol, c.multiplier] as const] : [])));
}

/**
 * The last close per share: Chainlink's, like everywhere else on the site. The live feed's own close is the check. They
 * agree within half a percent, and where they don't (Google's A and C shares, a split on its way) the feed's is used.
 */
async function closeOf(symbol: string, feed: string, closedAt: number, shares: number | undefined): Promise<number | undefined> {
  const hit = closes.get(symbol);
  if (hit?.of === closedAt) return hit.price;
  const at = closedAt / 1000;
  const [rows, chain] = await Promise.all([perpCandles(feed, "5", at - 2 * HOUR, at).catch(() => []), getCloses(symbol).catch(() => [])]);
  const own = rows.filter((c) => c.time + 300 <= at && c.time >= at - 1.5 * HOUR).at(-1)?.close;
  if (!own) return undefined;
  const last = chain.at(-1);
  const official = shares && last?.[0] === at ? last[1] / shares : undefined;
  const price = official && Math.abs(official / own - 1) < 0.01 ? official : own;
  // Kept once Chainlink's is in, or it is clear that it won't fit.
  if (official) closes.set(symbol, { of: closedAt, price });
  return price;
}

export type PreMove = { symbol: string; pct: number };
export async function preMarketMoves(now = Date.now()): Promise<{ closedAt: number; list: PreMove[] } | undefined> {
  if (sessionAt(now) !== "pre-market") return undefined;
  const [closedAt] = pastCloses(now, 1);
  const shares = await multipliers().catch(() => new Map<string, number>());
  const list: PreMove[] = [];
  for (const m of await getPerpMarkets()) {
    const last = m.price && (await closeOf(m.symbol, m.feed, closedAt, shares.get(m.symbol)));
    if (!last) continue;
    const pct = (m.price! / last - 1) * 100;
    // A jump this size overnight is a split or a broken price far more often than news.
    if (Math.abs(pct) < 25) list.push({ symbol: m.symbol, pct });
  }
  list.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  return list.length >= 5 ? { closedAt, list } : undefined;
}

const p1 = (x: number) => `${Math.abs(x).toFixed(1)}%`;
const named = (l: PreMove[]) => l.map((m) => `${ticker(m.symbol)} ${m.pct < 0 ? "−" : "+"}${p1(m.pct)}`).join(", ");

export function preMarketCard(d: NonNullable<Awaited<ReturnType<typeof preMarketMoves>>>, now = Date.now()): ReadCard {
  const day = new Date(d.closedAt).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
  const opens = new Date(nextOpen(now)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  const [top] = d.list;
  const name = companyName(top.symbol);
  const quiet = Math.abs(top.pct) < 0.5;
  const up = d.list.filter((m) => m.pct >= 0.1);
  const down = d.list.filter((m) => m.pct <= -0.1);
  const headline = quiet
    ? "A quiet morning: no stock here has moved half a percent"
    : `${name} is ${top.pct > 0 ? "up" : "down"} ${p1(top.pct)} before the open, the biggest move here`;
  const line = [
    `${up.length} of ${d.list.length} stocks are above ${day}'s close and ${down.length} below.`,
    up.length ? `Rising: ${named(up.slice(0, 3))}.` : "",
    down.length ? `Falling: ${named(down.slice(0, 3))}.` : "",
    `US trading opens at ${opens} New York time, and early moves can fade or grow by then.`,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    id: "premarket",
    kind: "premarket",
    tone: quiet ? "white" : top.pct > 0 ? "green" : "red",
    tag: "Pre-market today",
    headline,
    line,
    source: "Live pre-market prices against the last close",
    share: `Before the US open: ${named(d.list.slice(0, 4))}. Live on Stock Port.`,
    cta: { href: `/stocks/${top.symbol.toLowerCase()}`, label: `See ${ticker(top.symbol)}` },
    more: { href: `/perps?stock=${top.symbol.toLowerCase()}`, label: "Live chart" },
  };
}
