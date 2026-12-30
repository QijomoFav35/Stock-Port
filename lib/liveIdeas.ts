/**
 * Server only. Every 30 seconds, after the cards and prices are renewed (instrumentation.ts), what they say is turned into
 * lines for the home page's box. It reads what is in memory already: no request, no AI. Visitors get the finished list.
 */
import { UNIVERSE } from "@/lib/baskets";
import { getBasketPulse } from "@/lib/basketPulse";
import { getDiscover } from "@/lib/discover";
import { getMarketRead } from "@/lib/marketRead";
import { sessionAt } from "@/lib/marketSession";
import { stockFlow } from "@/lib/poolFlow";
import { liveLines, type Idea } from "@/lib/promptIdeas";

export type BoxLines = { live: Idea[]; cases: string[] };
const g = globalThis as unknown as { __boxLines?: BoxLines & { at: number } };
/** "Today" must not outlive its day: a list that wasn't renewed isn't shown. */
const MAX_AGE = 10 * 60_000;

const symbolIn = (href?: string) => UNIVERSE.find((s) => href?.toLowerCase().startsWith(`/stocks/${s.toLowerCase()}`));

export async function warmIdeas(now = Date.now()): Promise<void> {
  const [list, read, pulse] = await Promise.all([getDiscover(), getMarketRead().catch(() => undefined), getBasketPulse().catch(() => undefined)]);
  const live = liveLines({
    open: sessionAt(now) === "open",
    moves: list.flatMap((s) => (s.d1 === undefined ? [] : [{ symbol: s.symbol, d1: s.d1 }])),
    baskets: (pulse?.baskets ?? []).flatMap((b) => (Number.isFinite(b.d1) ? [{ id: b.id, d1: b.d1 as number }] : [])),
    flow: UNIVERSE.flatMap((symbol) => {
      const f = stockFlow(symbol);
      return f ? [{ symbol, net: f.buyUsd - f.sellUsd }] : [];
    }),
    // Cards from an earlier day stay up for a while. They are no news.
    cards: (read?.cards ?? []).filter((c) => !c.at || now - c.at < 60 * 60_000).map((c) => ({ kind: c.kind, symbol: symbolIn(c.cta?.href), up: c.tone === "green" })),
  });
  g.__boxLines = { live, cases: list.filter((s) => s.bull && s.bear).map((s) => s.symbol), at: now };
}

/** From memory, never a wait. Without a fresh list the lines that hold on any day are used. */
export function boxLines(now = Date.now()): BoxLines {
  const x = g.__boxLines;
  return x ? { live: now - x.at < MAX_AGE ? x.live : [], cases: x.cases } : { live: [], cases: [] };
}
