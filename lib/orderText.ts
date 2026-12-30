/**
 * What someone asks the chat to trade, read from their own words. No AI and no network, so scripts/check-orders.mjs can
 * test it.
 *  - readOrder understands the whole sentence or nothing. Half a sentence is never an order.
 *  - doubt is the gate behind the AI: the amount, the stock and the timing of a trade it prepares must be in what the
 *    person typed. Anything else becomes a question.
 */
import { readAmount } from "./amount.ts";
import { BASKETS, UNIVERSE } from "./baskets.ts";
import { COMPANY, ticker } from "./companies.ts";

export type Target = { basketId: string; name: string } | { symbol: string; name: string };
/** A part of what is held, or dollars of it. */
export type Size = { pctBps: number } | { usd: number };
export type Order =
  | { kind: "buy"; target: Target; usd?: number }
  | { kind: "sell"; target: Target; size?: Size }
  | { kind: "swap"; from: "ETH" | "USDC"; to?: string; amount: number };

const stock = (symbol: string): Target => ({ symbol, name: ticker(symbol) });
const same = (a: Target, b: Target) => ("symbol" in a ? "symbol" in b && a.symbol === b.symbol : "basketId" in b && a.basketId === b.basketId);

// ------------------------------------------------------------------ names

export const BASKET_WORDS: [RegExp, string][] = [
  [/\b(big ?7|big seven|mag ?7|magnificent ?7|magnificent seven)\b/i, "big7"],
  [/\bai[ -]?bubble\b/i, "ai-bubble"],
  [/\bipo[ -]?szn\b|\bipo season\b/i, "ipo-szn"],
  [/\bport[ -]?elon\b|\belon\b/i, "port-elon"],
  [/\bcrypto[ -]?(port|bros)\b/i, "crypto-bros"],
  [/\bchips?[ -]?port\b/i, "chip-port"],
  [/\bcloud[ -]?port\b/i, "cloud-port"],
];
const basket = (id: string): Target => ({ basketId: id, name: BASKETS.find((b) => b.id === id)!.name });

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Every way to write a stock in one word or two: "nvda", "nvdac", "nvidia". */
const STOCK_WORDS = new Map<string, string>(
  UNIVERSE.flatMap((s) => [s, ticker(s), COMPANY[s].name, COMPANY[s].news].map((w) => [plain(w), s] as [string, string])).concat([["goog", "GOOGLc"]]),
);

/** The one stock or basket that a few words name, when they name nothing else. */
export function targetOf(words: string): Target | undefined {
  const t = words.trim().replace(/^(?:my|the) /i, "").replace(/ (?:baskets?|stocks?|shares?|tokens?)$/i, "").trim();
  for (const [re, id] of BASKET_WORDS) if (t.match(re)?.[0].length === t.length) return basket(id);
  // "now" is a word first and ServiceNow's ticker second.
  if (t !== "NOW" && plain(t) === "now") return undefined;
  const s = STOCK_WORDS.get(plain(t));
  return s ? stock(s) : undefined;
}

/** Every stock and basket named anywhere in a text. */
export function named(text: string): Target[] {
  const out: Target[] = [];
  const add = (t: Target) => void (out.some((o) => same(o, t)) || out.push(t));
  let rest = text;
  for (const [re, id] of BASKET_WORDS)
    if (re.test(rest)) {
      add(basket(id));
      rest = rest.replace(new RegExp(re.source, "gi"), " ");
    }
  const words = rest.match(/[A-Za-z]+/g) ?? [];
  words.forEach((w, i) => {
    if (plain(w) === "now" && !(w === "NOW" && /[a-z]/.test(text))) return;
    const s = STOCK_WORDS.get(plain(w)) ?? STOCK_WORDS.get(plain(w + (words[i + 1] ?? "")));
    if (s) add(stock(s));
  });
  return out;
}

// ------------------------------------------------------------------ amounts

const NUM = String.raw`\d(?:[\d.,]*\d)?`;
const COIN = String.raw`(?:\$|usdc?\b|dollars?\b|bucks?\b|d[oó]lar(?:es)?\b|美元)`;
const AMT = String.raw`(?:\$\s?${NUM}\s?k?\b|${NUM}\s?k?\s?${COIN})`;
const PCT = String.raw`(?:${NUM}\s?(?:%|percent\b))`;

const value = (num: string, k: string | undefined, comma: boolean) => {
  const v = readAmount(num, comma);
  return v ? Number(v) * (k ? 1000 : 1) : undefined;
};
const numbers = (xs: (number | undefined)[]) => xs.filter((x): x is number => x !== undefined);
const withoutNames = (t: string) => BASKET_WORDS.reduce((s, [re]) => s.replace(new RegExp(re.source, "gi"), " "), t);

/** Every amount written as dollars. */
function dollarsIn(text: string, comma: boolean): number[] {
  const re = new RegExp(String.raw`\$\s?(${NUM})\s?(k\b)?|(${NUM})\s?(k)?\s?${COIN}`, "gi");
  return numbers([...withoutNames(text).matchAll(re)].map((m) => value(m[1] ?? m[3], m[2] ?? m[4], comma)));
}
const ALL = /\b(all|everything|entire|whole|max|todos?|todas?|tudo|tout|toute|tous|toutes|hepsi(?:ni)?|t[üu]m[üu]n[üu]?|tamam[ıi]n?[ıi]?)\b|全部|所有/i;
const HALF = /\b(half|mitad|metade|moiti[eé]|yar[ıi]s[ıi]n?[ıi]?)(?!\p{L})|一半/iu;
const QUARTER = /\b(quarter|cuarto|cuarta parte|quarto|quart|[çc]eyre(?:k|[ğg]ini))\b|四分之一/i;
/** Every part of a holding a text names, in percent. */
function partsIn(text: string, comma: boolean): number[] {
  const re = new RegExp(String.raw`(${NUM})\s?(?:%|percent\b|por ciento\b|por cento\b|pour cent\b)|(?:%|百分之|y[üu]zde )\s?(${NUM})`, "gi");
  const out = numbers([...withoutNames(text).matchAll(re)].map((m) => value(m[1] ?? m[2], undefined, comma)));
  if (HALF.test(text)) out.push(50);
  else if (QUARTER.test(text)) out.push(25);
  else if (ALL.test(text)) out.push(100);
  return out;
}
/** Every number at all. */
const anyIn = (text: string, comma: boolean) => numbers([...withoutNames(text).matchAll(new RegExp(String.raw`(${NUM})\s?(k\b)?`, "gi"))].map((m) => value(m[1], m[2], comma)));

// ------------------------------------------------------------------ whole sentences

const re = (s: string) => new RegExp(`^${s}$`, "i");
const BUY = [
  re(String.raw`(?:buy|get|invest|put|port|start with|get started with)(?: me)? (${AMT})(?: worth)?(?: of| in| into| on)?(?: some)? (.+)`),
  re(String.raw`(?:buy|get)(?: me)?(?: some)? (.+?)(?: (?:for|with) (${AMT}))?`),
];
const SELL = [
  re(String.raw`sell (${AMT}|${PCT}|all|half|a quarter)(?: worth)?(?: of)? (.+)`),
  re(String.raw`sell(?: some)?(?: of)? (.+?)(?: (${AMT}|${PCT}|all))?`),
  // "sell 2 NVDA": a count could be tokens or shares, so there is no size yet.
  re(String.raw`sell ${NUM}(?: shares?| tokens?)?(?: of)? (.+)`),
];
const SWAP = re(String.raw`(?:swap|convert|change) \$?(${NUM}) ?(eth|usdc)(?: (?:to|into|for) ([a-z0-9]{2,10}))?(?: for gas)?`);

/** The order in a sentence, or undefined when any word of it isn't understood. `comma`: this reader writes 1.5 as 1,5. */
export function readOrder(text: string, comma = false): Order | undefined {
  const t = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[?!.\s]+$/, "")
    .replace(/^(?:(?:hey|hi|please|pls|can you|could you|i want to|i'd like to|i wanna|let's|lets),? )+/i, "")
    .replace(/(?:,? (?:please|pls|now|for me|thanks|thank you))+$/, "");
  const usd = (s?: string) => (s ? dollarsIn(s, comma)[0] : undefined);

  const swap = t.match(SWAP);
  if (swap) {
    const amount = value(swap[1], undefined, comma);
    return amount === undefined ? undefined : { kind: "swap", from: swap[2].toUpperCase() as "ETH" | "USDC", to: swap[3]?.toUpperCase(), amount };
  }
  const paid = t.match(BUY[0]);
  if (paid) {
    const target = targetOf(paid[2]);
    const n = usd(paid[1]);
    return target && n !== undefined ? { kind: "buy", target, usd: n } : undefined;
  }
  const bought = t.match(BUY[1]);
  if (bought) {
    const target = targetOf(bought[1]);
    const n = usd(bought[2]);
    return target && (!bought[2] || n !== undefined) ? { kind: "buy", target, usd: n } : undefined;
  }
  const size = (s: string): Size | undefined => {
    const n = usd(s);
    if (n !== undefined) return { usd: n };
    const p = partsIn(s, comma)[0];
    return p === undefined ? undefined : { pctBps: Math.round(p * 100) };
  };
  const part = t.match(SELL[0]);
  if (part) {
    const target = targetOf(part[2]);
    const s = size(part[1]);
    if (target && s) return { kind: "sell", target, size: s };
    return undefined;
  }
  const sold = t.match(SELL[1]);
  const what = sold && targetOf(sold[1]);
  if (sold && what) {
    const s = sold[2] ? size(sold[2]) : undefined;
    return sold[2] && !s ? undefined : { kind: "sell", target: what, size: s };
  }
  const count = t.match(SELL[2]);
  const counted = count && targetOf(count[1]);
  return counted ? { kind: "sell", target: counted } : undefined;
}

// ------------------------------------------------------------------ the gate behind the AI

export type Prepared =
  | { kind: "buy"; basketId: string; usd: number }
  | { kind: "sell"; basketId?: string; symbol?: string; pctBps?: number; usd?: number }
  | { kind: "swap"; from: "ETH" | "USDC"; amount: string };

const TRADE = /\b(buy|get|sell|swap|convert|invest|put|compra\w*|vend[aeo]\w*|cambi\w*|troc\w*|ach[eè]t\w*|[ée]chang\w*|al|sat|takas)\b|买|卖|兑换/i;
const NOT = /\b(don'?t|do not|never|none|not|nothing|cancel|no (?:quiero|quero|vend\w+|compr\w+))\b|不要|别/i;
const WAITS =
  /\b(if|when|whenever|unless|until|after|tomorrow|tonight|later|next (?:week|month|year|open|\w+day)|on (?:mon|tues|wednes|thurs|fri)day|every|daily|weekly|monthly|limit order|stop[ -]?loss|below|above|under|at \$|si|se (?:cai|cair|baixar|subir|descer)|cuando|quando|quand|ma[ñn]ana|amanh[ãa]|demain|cada|chaque|e[ğg]er|yar[ıi]n|her g[üu]n)(?!\p{L})|如果|明天|每天|每周|低于|高于/iu;
const KEEPS = /\b(but|except|excluding|leave|keep|minus)\b/i;
const MORE = /\b(?:and )?then\b|\bafter (?:that|this)\b|\band (?:buy|sell|swap|borrow|loop|send|lend|earn|deposit|bridge|turn on)\b/i;

export const howMuch = (name: string) => `How much of your ${name}? Say dollars or a percent, like $20, 50% or all.`;
const near = (list: number[], n: number) => list.some((x) => Math.abs(x - n) < 0.005);

/**
 * A question to ask instead of showing the trade, or undefined when the person's own words back all of it.
 * `said`: what they typed, oldest first. An earlier message only counts for what the last one leaves open.
 */
export function doubt(a: Prepared, said: string[], comma = false): string | undefined {
  const last = said[said.length - 1] ?? "";
  const before = said.slice(-4, -1).reverse();
  if (NOT.test(last)) return "I didn't prepare a trade. Tell me what to do and how much.";
  if (WAITS.test(last.replace(/\bafter (?:that|this)\b/gi, " "))) return "I can't wait for a price or a time yet. Say it without the condition and I'll prepare it for now.";
  if (KEEPS.test(last)) return "Say how much to trade, not how much to keep. For example 90%.";

  if (a.kind !== "swap") {
    const want: Target = "symbol" in a && a.symbol ? stock(a.symbol) : { basketId: a.basketId ?? "", name: "" };
    const names = [last, ...before].map(named).find((l) => l.length) ?? [];
    if (!names.some((n) => same(n, want))) return a.kind === "buy" ? "Which basket do you want to buy?" : "Which stock or basket do you want to sell?";
  }
  /** The newest message that gives an amount. A new request ("sell my TSLA") never borrows one from an older request. */
  const found = (list: (t: string) => number[]) => [last, ...(TRADE.test(last) ? [] : before)].map(list).find((l) => l.length) ?? [];
  if (a.kind === "buy") {
    const dollars = found((t) => dollarsIn(t, comma));
    return near(dollars.length ? dollars : found((t) => anyIn(t, comma)), a.usd) ? undefined : "How many dollars do you want to spend?";
  }
  if (a.kind === "swap") return near(found((t) => anyIn(t, comma)), Number(a.amount)) ? undefined : `How much ${a.from} do you want to swap?`;
  const backed = a.usd !== undefined ? near(found((t) => dollarsIn(t, comma)), a.usd) : a.pctBps !== undefined && near(found((t) => partsIn(t, comma)), a.pctBps / 100);
  return backed ? undefined : howMuch(a.symbol ? ticker(a.symbol) : (BASKETS.find((b) => b.id === a.basketId)?.name ?? "stock"));
}

/** They asked for more than one card can do: a second step, or a second stock. */
export const asksMore = (text: string) => MORE.test(text) || named(text).length > 1;
