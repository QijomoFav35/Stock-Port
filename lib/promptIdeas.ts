/**
 * The lines in the home page's box: typed into it one after another, and listed under it before anyone types.
 *
 * Two kinds, in turns. News lines point to something to look at. Action lines open a place to act: a basket, a stock's buy
 * box, perps. An action never gives a reason, a direction or a promise ("it will go up, buy it"), so it stays a button and
 * doesn't become advice; scripts/check-ideas.mjs refuses such words. `liveLines` turns what the site knows right now into
 * news lines (lib/liveIdeas.ts gathers it in the background). `ideas` mixes them with lines that are always true.
 */
import { BASKETS, UNIVERSE } from "./baskets.ts";
import { ticker } from "./companies.ts";

export type Idea = { /** English, with {0} for `name` and {1} for `num`. */ text: string; name?: string; num?: string; href: string; /** Opens a place to act. Only where the visitor's country allows it. */ act?: "trade" | "perps" };

/** What the site knows at this moment. Everything is optional: right after a start little is. */
export type Facts = {
  open: boolean;
  /** Moves of the session that is running, or of the last one. */
  moves?: { symbol: string; d1: number }[];
  baskets?: { id: string; d1: number }[];
  /** Net dollars into each stock on Base in 24 hours. */
  flow?: { symbol: string; net: number }[];
  /** The insight cards that are up, with the stock each is about. */
  cards?: { kind: string; symbol?: string; up?: boolean }[];
};

const page = (s: string) => `/stocks/${s.toLowerCase()}`;
const pct = (d: number) => `${(Math.abs(d) * 100).toFixed(1)}%`;

/** Lines from what is going on, the most telling first. */
export function liveLines(f: Facts): Idea[] {
  const out: Idea[] = [];
  const card = (k: string) => f.cards?.find((c) => c.kind === k);
  const add = (x: Idea | undefined | false | "") => x && out.push(x);

  for (const c of f.cards?.filter((c) => c.kind === "why" && c.symbol) ?? []) add({ text: "See what's behind the move in {0}", name: c.symbol, href: "/insights" });
  const moves = [...(f.moves ?? [])].filter((m) => Math.abs(m.d1) >= 0.005).sort((a, b) => b.d1 - a.d1);
  const move = (m: { symbol: string; d1: number } | undefined): Idea | undefined =>
    m && {
      text: f.open ? (m.d1 > 0 ? "{0} is up {1} today, check the chart" : "{0} is down {1} today, check the chart") : m.d1 > 0 ? "{0} closed up {1}, check the chart" : "{0} closed down {1}, check the chart",
      name: m.symbol,
      num: pct(m.d1),
      href: page(m.symbol),
    };
  add(move(moves.find((m) => m.d1 > 0)));
  add(move(moves.findLast((m) => m.d1 < 0)));
  const whale = card("onchain");
  add(whale?.symbol && { text: "Check the whale trades in {0}", name: whale.symbol, href: "/insights" });
  add(card("premarket") && { text: "Check the pre-market movers", href: "/insights" });
  const flow = [...(f.flow ?? [])].filter((x) => Math.abs(x.net) >= 10_000).sort((a, b) => b.net - a.net);
  if (flow[0]?.net > 0) add({ text: "{0} leads net inflows on Base, check the flows", name: flow[0].symbol, href: "/insights" });
  if ((flow.at(-1)?.net ?? 0) < 0) add({ text: "{0} leads net outflows on Base, check the flows", name: flow.at(-1)!.symbol, href: "/insights" });
  const gap = card("gap");
  add(gap?.symbol && { text: gap.up ? "{0} trades above its last close on Base, take a look" : "{0} trades below its last close on Base, take a look", name: gap.symbol, href: "/insights" });
  const b = [...(f.baskets ?? [])].filter((x) => Math.abs(x.d1) >= 0.005).sort((x, y) => Math.abs(y.d1) - Math.abs(x.d1))[0];
  const basket = b && BASKETS.find((x) => x.id === b.id);
  add(basket && { text: b.d1 > 0 ? "{0} is up {1} in 24h, see what's inside" : "{0} is down {1} in 24h, see what's inside", name: basket.name, num: pct(b.d1), href: `/baskets?basket=${basket.id}` });
  const corp = card("corp");
  add(corp?.symbol && { text: "{0} has a corporate action coming, see the details", name: corp.symbol, href: page(corp.symbol) });
  const hint = card("hint");
  add(hint?.symbol && { text: "See how {0} traded on days like the next one", name: hint.symbol, href: "/insights" });
  add(card("weekend") && { text: "Markets take a break, see what Loan Guard does", href: "/protect" });
  add(card("market") && { text: "See what moved the market", href: "/insights" });
  add(card("risk") && { text: "See how close stock loans are to liquidation", href: "/protect" });
  return out;
}

const STOCKS = [...UNIVERSE].reverse() as string[];
const PORTS = [...BASKETS].reverse();
/** Aave takes no loans against these. */
const NO_LOAN = ["INTCc", "SNDKc", "CRCLc"];
const LOANS = STOCKS.filter((s) => !NO_LOAN.includes(s));
const at = <T,>(list: readonly T[], i: number) => list[i % list.length];

/** Lines that hold on any day, for turn `n`. `cases`: stocks whose page has a bull and a bear case. */
function always(n: number, cases: readonly string[]): Idea[] {
  const cased = STOCKS.filter((s) => cases.includes(s));
  const b = at(PORTS, n);
  return [
    ...(cased.length ? [{ text: "Check the bull and bear case for {0}", name: at(cased, n), href: `${page(at(cased, n))}#thesis` }] : []),
    { text: "See what's inside {0}", name: b.name, href: `/baskets?basket=${b.id}` },
    { text: "See the price history of {0}", name: at(STOCKS, n + 9), href: page(at(STOCKS, n + 9)) },
    { text: "See how borrowing against {0} works", name: at(LOANS, n + 3), href: "/borrow" },
    { text: "See the price history of {0}", name: at(STOCKS, n + 14), href: page(at(STOCKS, n + 14)) },
  ];
}

/** The stocks people are looking at now, those the live lines name first, then all others in turn. */
const busy = (live: readonly Idea[], n: number) => {
  const named = live.flatMap((x) => (x.name && STOCKS.includes(x.name) ? [x.name] : []));
  return [...new Set([...named, ...STOCKS.map((_, i) => at(STOCKS, n + i))])];
};

/** A basket to buy, perps to trade, a stock to buy. What the country doesn't allow is left out. */
function acts(n: number, live: readonly Idea[], may: { trade: boolean; perps: boolean }): Idea[][] {
  const ports = PORTS.map((_, i) => at(PORTS, n + i));
  const list = busy(live, n);
  // The most talked about stock isn't always the same one: the turn picks where to start among the first four.
  const from = (k: number) => [...list.slice(k), ...list.slice(0, k)];
  const slug = (s: string) => s.toLowerCase();
  return [
    may.trade ? [...(n % 2 ? [] : [{ text: "Buy your first basket of stocks", href: "/baskets", act: "trade" as const }]), ...ports.map((b) => ({ text: "Buy {0}, {1} stocks in one go", name: b.name, num: String(b.legs.length), href: `/baskets?basket=${b.id}`, act: "trade" as const }))] : [],
    may.perps ? from(n % 4).map((s) => ({ text: n % 2 ? "Open a long or short on {0}" : "Trade {0} perps, long or short", name: s, href: `/perps?stock=${slug(s)}`, act: "perps" as const })) : [],
    may.trade ? from((n + 1) % 4).map((s) => ({ text: "Buy $100 of {0}", name: s, href: `${page(s)}?side=buy&usd=100#trade`, act: "trade" as const })) : [],
  ];
}

/**
 * Six lines for the box, no company twice: news, a basket, perps, news, a stock, news. `opened` counts how often it was
 * used: the first time brings the top live lines, then the next ones. `n` picks the others.
 */
export function ideas(opened: number, n: number, live: readonly Idea[], cases: readonly string[], may: { trade: boolean; perps: boolean }): Idea[] {
  const at0 = live.length ? (opened * 3) % live.length : 0;
  const now = [...live.slice(at0), ...live.slice(0, at0)];
  const turn = n + opened;
  const [basket, perps, stock] = acts(turn, live, may);
  const news = [...now.slice(0, 2), ...always(turn, cases), ...now.slice(2)];
  for (let i = 1; i < 6; i++) news.push(...always(turn + i, cases));
  const used: Idea[] = [];
  const next = (list: readonly Idea[]) => {
    const free = list.filter((x) => !used.some((y) => (x.name ? y.name === x.name : y.text === x.text)));
    const x = free.find((x) => !used.some((y) => y.text === x.text)) ?? free[0]; // another kind of line where there is one
    if (x) used.push(x);
    return x;
  };
  // The news picks its companies first, so an action never takes the day's biggest move out of the list.
  const told = [next(news), next(news), next(news)];
  const todo = [next(basket), next(perps), next(stock)];
  return [told[0], todo[0], todo[1], told[1], todo[2], told[2]].map((x) => x ?? next(news)).filter((x) => x !== undefined);
}

/** Turns until every stock and basket had its place. */
export const TURNS = STOCKS.length * PORTS.length;

/** Orders the box can finish once someone has started to type one. Never shown before. */
export const BUYS = [...PORTS.map((b) => b.name), ...STOCKS.map(ticker)].map((n) => `Buy $50 of ${n}`);
/** The words typed so far start an order. */
export const ordering = (q: string) => /^(?:b|bu|buy|s|se|sel|sell)(?:\s|$)/i.test(q.trimStart());
