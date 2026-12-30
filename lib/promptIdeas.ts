/**
 * The lines in the home page's box: typed into it one after another, and listed under it before anyone types. Made from
 * the stocks and baskets the app has, so a new one shows up here by itself. Every visit and every opening starts
 * somewhere else.
 * `ask` goes to the chat and is an order lib/orderText.ts can read. `href` opens a page.
 */
import { BASKETS, UNIVERSE } from "./baskets.ts";
import { ticker } from "./companies.ts";

export type Idea = { /** English, with {0} for `name`. */ text: string; name: string; ask?: string; href?: string; perps?: boolean };

/** Big 7 is on the page already. */
const STOCKS = [...UNIVERSE].reverse() as string[];
const PORTS = [...BASKETS].reverse().filter((b) => b.id !== "big7");
/** Aave takes no loans against these. */
const NO_LOAN = ["INTCc", "SNDKc", "CRCLc"];
const DOLLARS = [50, 100, 75, 150];

/** Put a stock off, and people want to see why. Only for a stock whose page has both sides of the case. */
const HOLD_BACK = ["Don't buy {0} yet, see the bear case", "Try to talk yourself out of {0}", "{0} can wait, read both sides"];

const at = <T,>(list: readonly T[], i: number) => list[i % list.length];
const page = (s: string) => `/stocks/${s.toLowerCase()}`;

/** Six ideas, one of each kind, for turn `n`. `cases`: stocks with a bull and a bear case. */
export function ideas(n: number, cases: readonly string[], perps: boolean): Idea[] {
  const cased = STOCKS.filter((s) => cases.includes(s));
  const usd = (i: number) => at(DOLLARS, n + i);
  const port = (i: number): Idea => {
    const b = at(PORTS, n + i * 2);
    return { text: `Buy $${usd(i)} of {0}`, name: b.name, ask: `Buy $${usd(i)} of ${b.name}` };
  };
  const stock = (i: number): Idea => {
    const s = at(STOCKS, n + i * 7);
    return { text: `Buy $${usd(i + 2)} of {0}`, name: s, ask: `Buy $${usd(i + 2)} of ${ticker(s)}` };
  };
  const hold = (i: number): Idea => {
    if (!cased.length) return stock(i + 1);
    const s = at(cased, n + 9 + i * 4);
    return { text: at(HOLD_BACK, n + i), name: s, href: page(s) };
  };
  const perp = (i: number): Idea => {
    const s = at(STOCKS, n + 5 + i * 8);
    return { text: (n + i) % 2 ? "Go short on {0} with perps" : "Go long on {0} with perps", name: s, href: `/perps?stock=${s.toLowerCase()}`, perps: true };
  };
  const keep: Idea = { text: "Keep your {0} and borrow against it", name: at(STOCKS.filter((s) => !NO_LOAN.includes(s)), n + 3), href: "/borrow" };
  const list = perps ? [hold(0), port(0), perp(0), hold(1), stock(0), perp(1)] : [hold(0), port(0), stock(0), hold(1), port(1), keep];
  return list.filter((x, i) => list.findIndex((y) => y.text === x.text && y.name === x.name) === i);
}

/** Turns until every stock and basket had its place. */
export const TURNS = STOCKS.length;

/** The next buy to suggest in the chat: another basket each time. */
let turn = Math.floor(Math.random() * PORTS.length);
export const nextBuy = () => `Buy $50 of ${at(PORTS, turn++).name}`;
/** Every buy the box can finish while someone types. */
export const BUYS = [...PORTS.map((b) => b.name), "Big 7", ...STOCKS.map(ticker)].map((n) => `Buy $50 of ${n}`);
