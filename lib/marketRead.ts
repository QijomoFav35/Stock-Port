/**
 * Market insights: a few cards that answer a question about a stock, not counters.
 *  - why:  why the biggest movers are moving, from filings, headlines, the rest of the market and Base trades (lib/insights.ts)
 *  - hint: what the stock did in past sessions like the next one, tested on its onchain closes (lib/patterns.ts)
 *  - whale: large trades leaning one way in a stock's Base pool
 *  - gap, risk, corp, weekend: things about to matter, shown only when they apply
 * Everything is built in the background and served from memory. No price targets, labelled not financial advice.
 */
import { UNIVERSE } from "@/lib/baskets";
import { readPoolFlow, stockFlow, type PoolRef } from "@/lib/poolFlow";
import { getAgentReport, type AgentReport } from "@/lib/guardAgent";
import { STOCK_RESERVES } from "@/lib/aave";
import { corpActionStatuses, type CorpActionStatus } from "@/lib/corporateActions";
import { getPegHealth } from "@/lib/pegHealth";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { marketClosed } from "@/lib/marketClock";
import { longBreak } from "@/lib/marketSession";
import { companyName, nextHint, sessionMoves, ticker, whyMoving, type Hint, type Why } from "@/lib/insights";
import type { Address } from "viem";
import type { ReadCard } from "@/lib/readCards";

export type MarketRead = { cards: ReadCard[]; asOf: number };

const MAX_CARDS = 6;
const SLOW_MS = 5 * 60_000;
/** Older than this is not shown: a reason for a move goes stale faster than a price. */
const KEEP_MS = 45 * 60_000;
const slowCache = new Map<string, { at: number; value: unknown }>();
const slowBusy = new Map<string, Promise<unknown>>();
/** The last answer at once, refreshed in the background every 5 minutes. The first one is waited for at most `ms`. */
async function slow<T>(key: string, read: () => Promise<T>, ms = 1500): Promise<T | undefined> {
  const hit = slowCache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (age >= SLOW_MS && !slowBusy.has(key)) {
    const p = read()
      .then((value) => void slowCache.set(key, { at: Date.now(), value }))
      .catch((e) => console.warn(`[market-read] ${key}: ${(e as Error).message}`))
      .finally(() => slowBusy.delete(key));
    slowBusy.set(key, p);
  }
  if (hit && age < KEEP_MS) return hit.value as T;
  await Promise.race([slowBusy.get(key), new Promise((r) => setTimeout(r, ms))]);
  return slowCache.get(key)?.value as T | undefined;
}

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`);
const num = (x: number) => x.toLocaleString("en-US");
const price = (x: number) => `$${x.toFixed(2)}`;
const signed = (x: number) => `${x >= 0 ? "+" : "-"}${(Math.abs(x) * 100).toFixed(1)}%`;
const tick = ticker;
/** Straight to the buy box for that stock. */
const buy = (symbol: string) => ({ href: `/stocks/${symbol.toLowerCase()}?side=buy#trade`, label: `Buy ${tick(symbol)}` });

type Insights = { why: Why[]; hint?: Hint; when: string; quiet?: { symbol: string; d1: number }; whale?: Whale };
type Whale = { symbol: string; selling: boolean; netUsd: number; count: number };

/** Each stock's main pool, for the trade reader. Pools rarely change, so this is looked up every 5 minutes. */
async function mainPools(): Promise<PoolRef[]> {
  const tokens = (await listTokenizedStocks()).filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
  const pegs = await getPegHealth(tokens);
  return tokens.flatMap((t) => {
    const pool = pegs.find((p) => p.symbol === t.symbol)?.pool;
    return pool ? [{ symbol: t.symbol, token: t.contract_address as Address, pool }] : [];
  });
}

async function buildInsights(): Promise<Insights> {
  const moves = await sessionMoves();
  const why = await whyMoving(moves);
  let whale: Whale | undefined;
  for (const symbol of UNIVERSE) {
    const f = stockFlow(symbol);
    if (!f || why.some((w) => w.symbol === symbol)) continue;
    const net = f.largeBuyUsd - f.largeSellUsd;
    const selling = net < 0;
    const count = selling ? f.largeSells : f.largeBuys;
    const lean = Math.abs(net) / Math.max(1, f.largeBuyUsd + f.largeSellUsd);
    if (count >= 3 && Math.abs(net) >= 50_000 && lean >= 0.1 && Math.abs(net) > (whale?.netUsd ?? 0)) whale = { symbol, selling, netUsd: Math.abs(net), count };
  }
  return { why, hint: nextHint(moves), when: moves.when, quiet: !why.length && moves.list[0] ? moves.list[0] : undefined, whale };
}

const FRESH_MS = 30_000; // a snapshot younger than this is served as is
const MAX_STALE_MS = 15 * 60_000; // older than this, wait for a rebuild instead of showing old numbers
const snap = globalThis as unknown as { __read?: { at: number; r: MarketRead }; __readBuild?: Promise<MarketRead | undefined> };

/** Rebuild once, shared by every caller that asks at the same time. */
function rebuild(): Promise<MarketRead | undefined> {
  snap.__readBuild ??= buildMarketRead()
    .then((r) => {
      if (r?.cards.length) snap.__read = { at: Date.now(), r };
      return r;
    })
    .catch((e) => {
      console.error("[market-read] rebuild", e);
      return snap.__read?.r;
    })
    .finally(() => (snap.__readBuild = undefined));
  return snap.__readBuild;
}

/**
 * The cards, served from memory. Fresh snapshot: returned at once. Stale snapshot: returned at once and rebuilt in the
 * background (stale-while-revalidate). No snapshot yet (first visit after a deploy): built now.
 * instrumentation.ts keeps it warm every 30 seconds, so visitors almost always hit memory.
 */
export async function getMarketRead(): Promise<MarketRead | undefined> {
  const s = snap.__read;
  const age = s ? Date.now() - s.at : Infinity;
  if (s && age < FRESH_MS) return s.r;
  if (s && age < MAX_STALE_MS) {
    void rebuild();
    return s.r;
  }
  return rebuild();
}

/** Force a rebuild now (used by the warm loop and the warm route). */
export const warmMarketRead = rebuild;

async function buildMarketRead(now = Date.now()): Promise<MarketRead | undefined> {
  // Each pass reads the next blocks of pool trades, in the background.
  void slow<PoolRef[]>("pools", mainPools)
    .then(async (p) => {
      if (!p) return;
      const before = stockFlow(p[0].symbol);
      await readPoolFlow(p);
      // The first full day of trades just came in: refresh the reasons now instead of in 5 minutes.
      const ins = slowCache.get("insights");
      if (!before && ins && stockFlow(p[0].symbol)) ins.at = Math.min(ins.at, Date.now() - SLOW_MS);
    })
    .catch((e) => console.warn(`[market-read] pool trades: ${(e as Error).message.slice(0, 160)}`));
  const [ins, agent, corp] = await Promise.all([
    slow<Insights>("insights", buildInsights),
    slow<AgentReport>("agent", () => getAgentReport()),
    slow<CorpActionStatus[]>("corp", () => corpActionStatuses(STOCK_RESERVES.map((r) => ({ symbol: r.symbol, token: r.token })))),
  ]);
  const cards: ReadCard[] = [];
  const p1 = (x: number) => `${(Math.abs(x) * 100).toFixed(1)}%`;

  // 1 · Why the biggest movers are moving.
  for (const w of ins?.why ?? []) {
    const name = companyName(w.symbol);
    const up = w.move > 0;
    const past = !/today/.test(ins!.when);
    cards.push({
      id: `why-${tick(w.symbol).toLowerCase()}`,
      kind: "why",
      tone: up ? "green" : "red",
      tag: `${tick(w.symbol)} ${signed(w.move)} ${ins!.when}`,
      headline: past ? `Why did ${name} ${up ? "go up" : "drop"} ${ins!.when}?` : `Why is ${name} ${up ? "going up" : "dropping"}?`,
      line: w.text,
      source: "",
      sources: w.sources,
      share: `Why ${past ? "did" : "is"} ${name} ${past ? (up ? "go up" : "drop") : up ? "going up" : "dropping"}? ${tick(w.symbol)} ${signed(w.move)} ${ins!.when}. ${w.text.length < 170 ? w.text : `${w.text.slice(0, w.text.lastIndexOf(" ", 165))}…`}`,
      cta: buy(w.symbol),
    });
  }
  if (ins?.quiet) {
    const { symbol, d1 } = ins.quiet;
    cards.push({
      id: "quiet",
      kind: "why",
      tone: "white",
      tag: "Quiet market",
      headline: `Nothing moved more than 1% ${ins.when}`,
      line: `The biggest move of the ${UNIVERSE.length} stocks we list is ${companyName(symbol)}, ${signed(d1)}. When that changes, the reason shows up here.`,
      source: "Chainlink prices on Base",
      share: `A quiet market ${ins.when}: none of the ${UNIVERSE.length} tokenized stocks on Stock Port moved more than 1%.`,
      cta: buy(symbol),
    });
  }

  // 2 · What usually happens next, from past sessions.
  if (ins?.hint) {
    const { symbol, p, base, lo, hi, target } = ins.hint;
    const name = companyName(symbol);
    const dayName = new Date(target).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
    const what = p.kind === "weekday" ? `${dayName}s` : p.kind === "afterDrop" ? "days after a drop of 3% or more" : "days after a rise of 3% or more";
    const plain = Math.abs(p.up / p.n - p.baseUp) < 0.15;
    cards.push({
      id: "hint",
      kind: "hint",
      tone: "yellow",
      tag: "Hint from past days",
      headline: p.kind === "weekday" ? `What does ${name} usually do on a ${dayName}?` : `What does ${name} do after a big ${p.kind === "afterDrop" ? "drop" : "rise"}?`,
      line:
        `It closed higher on ${p.up} of its last ${p.n} ${what}${plain ? ", about the same as any other day" : `, against ${Math.round(p.baseUp * 100)}% of all days`}. ` +
        `If ${dayName} lands in the usual range, ${tick(symbol)} closes between ${price(lo)} and ${price(hi)}. The last close was ${price(base)}. Small sample, not a forecast.`,
      source: "Closing prices from Chainlink since August",
      share: `${name} closed higher on ${p.up} of its last ${p.n} ${what}. Counted from onchain closing prices on @base. A past pattern, not a forecast.`,
      cta: buy(symbol),
    });
  }

  // 3 · Large trades leaning one way.
  if (ins?.whale) {
    const w = ins.whale;
    const name = companyName(w.symbol);
    cards.push({
      id: "whale",
      kind: "whale",
      tone: "blue",
      tag: "Large trades on Base",
      headline: `Who is ${w.selling ? "selling" : "buying"} ${name}?`,
      line: `Counting only trades of $10K or more in its Base pool, ${w.selling ? "sells beat buys" : "buys beat sells"} by ${usd(w.netUsd)} in 24 hours, over ${num(w.count)} ${w.selling ? "sells" : "buys"}. It shows where larger traders lean, not why.`,
      source: "Every swap in the pool, read from Base",
      share: `Larger traders are net ${w.selling ? "sellers" : "buyers"} of ${name} on @base: ${usd(w.netUsd)} in 24 hours, counting only trades of $10K or more.`,
      cta: buy(w.symbol),
    });
  }

  // 4 · What Base traders pay before the open: while US markets are closed the reference price stands still, the
  // pools keep trading.
  const closedNow = marketClosed(now);
  const gapTop = agent?.drift?.[0];
  if (closedNow && gapTop && Math.abs(gapTop.pct) >= 0.5) {
    const sym = tick(gapTop.symbol);
    const above = gapTop.pct > 0;
    const others = (agent?.drift ?? []).slice(1).filter((d) => Math.abs(d.pct) >= 0.5).slice(0, 2).map((d) => `${tick(d.symbol)} ${d.pct > 0 ? "+" : "-"}${Math.abs(d.pct).toFixed(1)}%`);
    cards.push({
      id: "gap",
      kind: "gap",
      tone: above ? "green" : "red",
      tag: "Before the open",
      headline: `Base traders price ${sym} ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "above" : "below"} the last close`,
      line:
        `US markets are closed, so the reference price for ${sym} is frozen. Its Base pool kept trading and now sits ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "higher" : "lower"}.` +
        (others.length ? ` Also off: ${others.join(", ")}.` : "") +
        " This is what traders are paying now, not a forecast.",
      source: "Base pool prices vs Chainlink reference",
      share: `US markets are closed, but ${sym} keeps trading on @base: its pool sits ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "above" : "below"} the last close. Live on Stock Port.`,
      cta: buy(gapTop.symbol),
    });
  }

  // 5 · Stock loans on Aave close to liquidation, if their stocks fall together.
  const loans = agent?.loans ?? [];
  if (loans.length) {
    const dropToLiq = (h: number) => (h > 1 ? 1 - 1 / h : 0);
    const near = loans.filter((l) => dropToLiq(l.health) <= 0.1);
    const nearUsd = near.reduce((s, l) => s + l.debtUsd, 0);
    const closest = [...loans].sort((a, b) => a.health - b.health)[0];
    const unguarded = near.filter((l) => !l.guarded).length;
    if (near.length) {
      cards.push({
        id: "risk",
      kind: "risk",
        tone: "yellow",
        tag: "At risk",
        headline: `${near.length} stock ${near.length === 1 ? "loan is" : "loans are"} within a 10% drop of liquidation`,
        line: `${usd(nearUsd)} borrowed against tokenized stocks on Aave could be liquidated if their stocks fall 10% together. The closest needs only a ${p1(dropToLiq(closest.health))} drop.${unguarded ? ` ${unguarded} of them ${unguarded === 1 ? "has" : "have"} no Loan Guard.` : ""}`,
        source: "Every open stock loan, read from Aave on Base",
        share: `${near.length} tokenized stock ${near.length === 1 ? "loan sits" : "loans sit"} within a 10% drop of liquidation on Aave on @base (${usd(nearUsd)} borrowed). Loan Guard repays before that happens. Live on Stock Port.`,
        cta: { href: "/protect#guard", label: "Turn on Loan Guard" },
      });
    }
  }

  // 6 · A corporate action Coinbase has scheduled onchain, in the next 7 days.
  const nowS = Math.floor(now / 1000);
  const soon = (corp ?? [])
    .filter((c) => c.state === "paused" || (c.effectiveAt && c.next && c.effectiveAt > nowS && c.effectiveAt - nowS <= 7 * 86_400))
    .sort((a, b) => (a.effectiveAt ?? 0) - (b.effectiveAt ?? 0));
  if (soon.length) {
    const c = soon[0];
    const sym = tick(c.symbol);
    const paused = c.state === "paused";
    const days = c.effectiveAt ? Math.max(0, Math.round((c.effectiveAt - nowS) / 86_400)) : 0;
    const whenTxt = days <= 0 ? "within a day" : `in ${days} ${days === 1 ? "day" : "days"}`;
    cards.push({
      id: "corp",
      kind: "corp",
      tone: "white",
      tag: "Coming up",
      headline: paused ? `${sym} transfers are paused for a corporate action` : `${sym} has a corporate action ${whenTxt}`,
      line: paused
        ? `Coinbase paused ${sym} onchain while a corporate action goes through. Buying and depositing it waits until it's done.`
        : `Coinbase scheduled a change to ${sym}'s share multiplier onchain, from ${c.multiplier?.toFixed(4)} to ${c.next?.toFixed(4)}. That's how a split or similar change shows up in the token.`,
      source: "Coinbase's corporate action contract on Base",
      share: paused
        ? `${sym} transfers are paused onchain on @base for a corporate action. Live on Stock Port.`
        : `${sym} has a corporate action scheduled onchain on @base ${whenTxt}. Live on Stock Port.`,
      cta: { href: `/stocks/${c.symbol.toLowerCase()}`, label: `See ${sym}` },
    });
  }

  // 7 · A weekend or holiday that starts within two days, on NYSE hours.
  const gapB = longBreak(now);
  const hours = Math.max(1, Math.round(((gapB.inside ? gapB.opensAt : gapB.closesAt) - now) / 3600_000));
  const when = hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const shut = `${gapB.days} ${gapB.days === 1 ? "day" : "days"}`;
  if (gapB.inside || hours <= 48) cards.push({
    id: "weekend",
      kind: "weekend",
    tone: "cerulean",
    tag: gapB.inside ? "Markets are closed" : gapB.holiday ? "Holiday warning" : "Weekend warning",
    headline: gapB.inside ? `US stock markets open again in ${when}` : `US stock markets shut for ${shut} in ${when}`,
    line: gapB.inside
      ? "When they open, prices can jump up or down all at once. If you borrowed against your stocks, keep Loan Guard on until then."
      : "When they open again, prices can jump up or down all at once. If you borrowed against your stocks, turn on Loan Guard first.",
    source: "US market hours",
    share: gapB.inside
      ? `US stock markets open again in ${when}, and prices can jump at the open. My loan against tokenized stocks on @base is protected with Stock Port.`
      : `US stock markets shut for ${shut} in ${when}. Prices can jump when they open again. Protect your loan against tokenized stocks on @base with Stock Port.`,
    cta: { href: "/protect#guard", label: "Turn on Loan Guard" },
  });


  return { cards: cards.slice(0, MAX_CARDS), asOf: now };
}

export async function getReadCard(id: string): Promise<{ card: ReadCard; asOf: number } | undefined> {
  const r = await getMarketRead().catch(() => undefined);
  const card = r?.cards.find((c) => c.id === id);
  return card && r ? { card, asOf: r.asOf } : undefined;
}
