/**
 * What whales are doing on Base, day and night. Counted from the stocks' main pools (lib/poolFlow.ts), so these cards keep
 * moving while the US market is closed. A pool sees trades, not people: a whale trade is one of $100K or more (WHALE_USD).
 * They are rare here, some days there is one or none, so a single one is a card. Several must lean one way to be called
 * accumulation or distribution. No network here: checked by scripts/check-insights.mjs.
 */
import type { StockFlow } from "@/lib/poolFlow";
import type { ReadCard } from "@/lib/readCards";
import type { Session } from "@/lib/marketSession";

/** `rest`: the net of every trade that isn't a whale's. */
export type Lean = { symbol: string; side: "buy" | "sell"; net: number; bought: number; sold: number; buys: number; sells: number; late?: number; rest: number };

/** With whales on both sides, one side must make up this share. Around half is no view. */
const MIN_SHARE = 0.6;

export function leanOf(symbol: string, day: StockFlow | undefined, late: StockFlow | undefined): Lean | undefined {
  if (!day || !(day.whaleBuys + day.whaleSells)) return undefined;
  const net = day.whaleBuyUsd - day.whaleSellUsd;
  if (Math.max(day.whaleBuyUsd, day.whaleSellUsd) / (day.whaleBuyUsd + day.whaleSellUsd) < MIN_SHARE) return undefined;
  return {
    symbol,
    side: net > 0 ? "buy" : "sell",
    net,
    bought: day.whaleBuyUsd,
    sold: day.whaleSellUsd,
    buys: day.whaleBuys,
    sells: day.whaleSells,
    late: late && late.whaleBuys + late.whaleSells ? late.whaleBuyUsd - late.whaleSellUsd : undefined,
    rest: day.buyUsd - day.sellUsd - net,
  };
}

/** The clearest buying and the clearest selling. */
export function topLeans(all: (Lean | undefined)[]): Lean[] {
  const by = (side: Lean["side"]) => all.filter((l): l is Lean => l?.side === side).sort((a, b) => Math.abs(b.net) - Math.abs(a.net))[0];
  return [by("buy"), by("sell")].filter((l): l is Lean => !!l);
}

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1e3)}K`);

export type Why = { reason: string; ahead?: string; /** Listed in the docs, never on the card. */ sources?: { label: string; url?: string }[] };
export const whyText = (w: Why) => [`Likely catalyst: ${w.reason}`, w.ahead ? `Next catalyst: ${w.ahead}` : ""];
/** `pct`: the pool price against the last close, only while the reference price stands still. */
export function onchainCard(l: Lean, name: string, ticker: string, session: Session, pct?: number, why?: Why): ReadCard {
  const buying = l.side === "buy";
  const one = l.buys + l.sells === 1;
  // The whole tape, so the card never says more than the flow does.
  const flipped = !one && l.late !== undefined && l.late !== 0 && l.late > 0 !== buying;
  const against = Math.abs(l.rest) >= 20_000 && l.rest > 0 !== buying;
  const diverges = pct !== undefined && Math.abs(pct) >= 0.3 && pct > 0 !== buying;
  const side = (n: number, x: number, what: string) => (n ? `${n} ${what} for ${usd(x)}` : "");
  const facts = [
    one
      ? `The only whale trade ($100K+) in ${ticker} in 24 hours.`
      : `Whale trades ($100K+) over 24 hours: ${[side(l.buys, l.bought, l.buys > 1 ? "buys" : "buy"), side(l.sells, l.sold, l.sells > 1 ? "sells" : "sell")].filter(Boolean).join(", ")}. That is a net ${buying ? "inflow" : "outflow"} of ${usd(Math.abs(l.net))}.`,
    one ? (l.late === undefined ? "" : "It came in the last 4 hours.") : l.late === undefined ? "No whale trades in the last 4 hours." : `Last 4 hours: a net ${l.late > 0 ? "inflow" : "outflow"} of ${usd(Math.abs(l.late))}.`,
    pct !== undefined && Math.abs(pct) >= 0.1 ? `${ticker} trades at a ${Math.abs(pct).toFixed(1)}% ${pct > 0 ? "premium" : "discount"} to its last close on Base${diverges ? ", so price has not followed the flow" : ""}.` : "",
    against ? `The rest of the market is on the other side, with a net ${l.rest > 0 ? "inflow" : "outflow"} of ${usd(Math.abs(l.rest))}.` : "",
  ];
  const story = why ? [...whyText(why), one ? "" : `The flow reads ${flipped || against || diverges ? "mixed" : buying ? "bullish" : "bearish"}. Not a forecast.`] : [];
  const headline = one ? `A whale ${buying ? "bought" : "sold"} ${usd(Math.abs(l.net))} of ${name}` : flipped ? `Whales flip to ${buying ? "selling" : "buying"} ${name}` : `Whales are ${buying ? "accumulating" : "distributing"} ${name}`;
  return {
    id: `onchain-${ticker.toLowerCase()}`,
    kind: "onchain",
    tone: buying ? "blue" : "white",
    tag: `${one ? "Whale alert" : "Whale flow"}${session === "open" ? ", intraday" : ""}`,
    headline,
    line: [...facts, ...story].filter(Boolean).join(" "),
    source: "",
    sources: why?.sources,
    share: `${headline} on @base${one ? " in one trade" : `: ${usd(l.bought)} bought vs ${usd(l.sold)} sold in whale trades ($100K+), last 24h`}. Live on Stock Port.`,
    cta: { href: `/stocks/${l.symbol.toLowerCase()}`, label: `See ${ticker}` },
  };
}

/** The numbers of the session in progress, ready from the first minute. The reasons follow in their own cards. */
export function intradayCard(list: { name: string; symbol: string; ticker: string; d1: number }[]): ReadCard | undefined {
  if (list.length < 5) return undefined;
  const all = [...list].sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1));
  const p1 = (x: number) => `${Math.abs(x * 100).toFixed(1)}%`;
  const named = (l: typeof all) => l.map((m) => `${m.ticker} ${m.d1 < 0 ? "−" : "+"}${p1(m.d1)}`).join(", ");
  const [top] = all;
  const up = all.filter((m) => m.d1 >= 0.001);
  const down = all.filter((m) => m.d1 <= -0.001);
  const quiet = Math.abs(top.d1) < 0.005;
  return {
    id: "intraday",
    kind: "intraday",
    tone: quiet ? "white" : top.d1 > 0 ? "green" : "red",
    tag: "Intraday",
    headline: quiet ? "Flat session so far: no name is up or down more than 0.5%" : `${top.name} is ${top.d1 > 0 ? "up" : "down"} ${p1(top.d1)} intraday, today's top mover`,
    line: [`Market breadth: ${up.length} up, ${down.length} down against the last close.`, up.length ? `Top gainers: ${named(up.slice(0, 3))}.` : "", down.length ? `Top losers: ${named(down.slice(0, 3))}.` : ""].filter(Boolean).join(" "),
    source: "",
    share: `Intraday: ${named(all.slice(0, 4))}. Live on Stock Port.`,
    cta: { href: `/stocks/${top.symbol.toLowerCase()}`, label: `See ${top.ticker}` },
    more: { href: `/perps?stock=${top.symbol.toLowerCase()}`, label: "Live chart" },
  };
}

/** While the market trades, the session leads. While it is closed, what happens onchain does. */
export function inOrder(cards: ReadCard[], session: Session): ReadCard[] {
  const order: ReadCard["kind"][] =
    session === "open"
      ? ["intraday", "market", "why", "onchain", "flow", "hint", "gap", "risk", "corp", "weekend"]
      : ["premarket", "onchain", "flow", "gap", "market", "why", "hint", "risk", "corp", "weekend"];
  return [...cards].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
