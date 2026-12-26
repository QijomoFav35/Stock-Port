/**
 * What large traders are doing on Base, day and night. Counted from the stocks' main pools (lib/poolFlow.ts), so these
 * cards keep moving while the US market is closed. A pool sees trades, not people: "large" is a trade of $10K or more.
 * Most large volume goes both ways, so a stock only gets a card when one side clearly outweighs the other.
 * No network here: checked by scripts/check-insights.mjs.
 */
import type { StockFlow } from "@/lib/poolFlow";
import type { ReadCard } from "@/lib/readCards";
import type { Session } from "@/lib/marketSession";

export type Lean = { symbol: string; side: "buy" | "sell"; net: number; bought: number; sold: number; late: number };

const MIN_NET = 50_000;
const MIN_TRADES = 3;
/** One side must make up this share of the large volume. Around half is arbitrage, not a view. */
const MIN_SHARE = 0.55;

export function leanOf(symbol: string, day: StockFlow | undefined, late: StockFlow | undefined): Lean | undefined {
  if (!day) return undefined;
  const net = day.largeBuyUsd - day.largeSellUsd;
  const side = net > 0 ? "buy" : "sell";
  const mine = side === "buy" ? day.largeBuyUsd : day.largeSellUsd;
  const trades = side === "buy" ? day.largeBuys : day.largeSells;
  if (Math.abs(net) < MIN_NET || trades < MIN_TRADES || mine / (day.largeBuyUsd + day.largeSellUsd) < MIN_SHARE) return undefined;
  return { symbol, side, net, bought: day.largeBuyUsd, sold: day.largeSellUsd, late: late ? late.largeBuyUsd - late.largeSellUsd : 0 };
}

/** The clearest buying and the clearest selling. */
export function topLeans(all: (Lean | undefined)[]): Lean[] {
  const by = (side: Lean["side"]) => all.filter((l): l is Lean => l?.side === side).sort((a, b) => Math.abs(b.net) - Math.abs(a.net))[0];
  return [by("buy"), by("sell")].filter((l): l is Lean => !!l);
}

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1e3)}K`);

export type Why = { reason: string; ahead?: string; /** Listed in the docs, never on the card. */ sources?: { label: string; url?: string }[] };
/** `pct`: the pool price against the last close, only while the reference price stands still. */
export function onchainCard(l: Lean, name: string, ticker: string, session: Session, pct?: number, why?: Why): ReadCard {
  const buying = l.side === "buy";
  const same = Math.sign(l.late) === Math.sign(l.net);
  const late =
    Math.abs(l.late) < 20_000
      ? "Large trades have been quiet or balanced in the last 4 hours."
      : `In the last 4 hours they net ${l.late > 0 ? "bought" : "sold"} ${usd(Math.abs(l.late))}${same ? "" : ", the other way"}.`;
  const facts = [
    `In 24 hours, trades of $10K or more came to ${usd(l.bought)} bought and ${usd(l.sold)} sold.`,
    late,
    pct !== undefined && Math.abs(pct) >= 0.1 ? `${ticker} trades ${Math.abs(pct).toFixed(1)}% ${pct > 0 ? "above" : "below"} its last close on Base.` : "",
  ];
  const story = why ? [`Likely reason: ${why.reason}`, why.ahead ? `Coming up: ${why.ahead}` : "", `Net ${buying ? "buying" : "selling"} suggests they expect a move ${buying ? "up" : "down"}. That is a reading, not a forecast.`] : [];
  const headline = `Large traders are net ${buying ? "buying" : "selling"} ${name}`;
  return {
    id: `onchain-${ticker.toLowerCase()}`,
    kind: "onchain",
    tone: buying ? "blue" : "white",
    tag: session === "open" ? "Onchain, intraday" : "Onchain now",
    headline,
    line: [...facts, ...story].filter(Boolean).join(" "),
    source: "",
    sources: why?.sources,
    share: `${headline} on @base: ${usd(l.bought)} bought and ${usd(l.sold)} sold in trades of $10K or more, last 24 hours. Live on Stock Port.`,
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
    headline: quiet ? "A quiet session so far: no stock here has moved half a percent" : `${top.name} is ${top.d1 > 0 ? "up" : "down"} ${p1(top.d1)} so far, the biggest move here`,
    line: [`${up.length} of ${all.length} stocks are up and ${down.length} are down since the last close.`, up.length ? `Rising: ${named(up.slice(0, 3))}.` : "", down.length ? `Falling: ${named(down.slice(0, 3))}.` : ""].filter(Boolean).join(" "),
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
      : ["premarket", "onchain", "gap", "flow", "market", "why", "hint", "risk", "corp", "weekend"];
  return [...cards].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
