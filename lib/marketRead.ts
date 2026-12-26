/**
 * Market insights: a few cards that answer a question about a stock, not counters.
 *  - market, why: what is driving the market and its biggest movers, from news, filings and Base trades (lib/insights.ts)
 *  - onchain: which way whales lean on Base, day and night, with the likely catalyst (lib/onchainCards.ts, lib/onchainWhy.ts)
 *  - intraday: the session in progress, in numbers
 *  - flow: which stocks money is moving into and out of on Base (lib/poolFlow.ts)
 *  - hint: what the stock did in past sessions like the next one, tested on its onchain closes (lib/patterns.ts)
 *  - gap, risk, corp, weekend: things about to matter, shown only when they apply
 * Everything is built in the background and served from memory. No price targets, labelled not financial advice.
 */
import { note } from "@/lib/insightLog";
import { carry, CARRY_MS } from "@/lib/carryCards";
import { sessionAt } from "@/lib/marketSession";
import { preMarketCard, preMarketMoves } from "@/lib/preMarket";
import { recall, remember } from "@/lib/keep";
import { staleClaim } from "@/lib/reportDates";
import { UNIVERSE } from "@/lib/baskets";
import { readPoolFlow, stockFlow, type PoolRef } from "@/lib/poolFlow";
import { getAgentReport, type AgentReport } from "@/lib/guardAgent";
import { STOCK_RESERVES } from "@/lib/aave";
import { corpActionStatuses, type CorpActionStatus } from "@/lib/corporateActions";
import { getPegHealth } from "@/lib/pegHealth";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { marketClosed } from "@/lib/marketClock";
import { longBreak } from "@/lib/marketSession";
import { companyName, marketStory, nextHint, sessionMoves, ticker, whyMoving, type Moves } from "@/lib/insights";
import { hasThesis } from "@/lib/thesis";
import { inOrder, intradayCard, leanOf, onchainCard, topLeans } from "@/lib/onchainCards";
import { onchainWhy } from "@/lib/onchainWhy";
import { inTerms } from "@/lib/terms";
import { inLine } from "@/lib/sense";
import type { Address } from "viem";
import type { ReadCard } from "@/lib/readCards";

export type MarketRead = { cards: ReadCard[]; asOf: number };

const MAX_CARDS = 12;
const SLOW_MS = 5 * 60_000;
/** Older than this is not shown: a reason for a move goes stale faster than a price. */
const KEEP_MS = 45 * 60_000;
const slowCache = new Map<string, { at: number; value: unknown }>();
const slowBusy = new Map<string, Promise<unknown>>();
/** The last answer at once, refreshed in the background every 5 minutes. The first one is waited for at most `ms`. */
async function slow<T>(key: string, read: () => Promise<T>, ms = 1500): Promise<T | undefined> {
  const hit = slowCache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (age >= KEEP_MS) slowCache.delete(key); // yesterday's numbers never pass for new ones
  if (age >= SLOW_MS && !slowBusy.has(key)) {
    const p = read()
      .then((value) => void slowCache.set(key, { at: Date.now(), value }))
      .catch((e) => note(`${key}: ${(e as Error).message}`))
      .finally(() => slowBusy.delete(key));
    slowBusy.set(key, p);
  }
  if (hit && age < KEEP_MS) return hit.value as T;
  await Promise.race([slowBusy.get(key), new Promise((r) => setTimeout(r, ms))]);
  return slowCache.get(key)?.value as T | undefined;
}

const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`);
const price = (x: number) => `$${x.toFixed(2)}`;
const signed = (x: number) => `${x >= 0 ? "+" : "-"}${(Math.abs(x) * 100).toFixed(1)}%`;
const tick = ticker;
/** Straight to the buy box for that stock. */
const buy = (symbol: string) => ({ href: `/stocks/${symbol.toLowerCase()}?side=buy#trade`, label: `Buy ${tick(symbol)}` });

/** Each stock's main pool, for the trade reader. Pools rarely change, so this is looked up every 5 minutes. */
async function mainPools(): Promise<PoolRef[]> {
  const tokens = (await listTokenizedStocks()).filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
  const pegs = await getPegHealth(tokens);
  return tokens.flatMap((t) => {
    const pool = pegs.find((p) => p.symbol === t.symbol)?.pool;
    return pool ? [{ symbol: t.symbol, token: t.contract_address as Address, pool }] : [];
  });
}

type Flow = { symbol: string; net: number; big: number; usd: number };
/** Net money in and out of every stock on Base, most bought first. */
function moneyFlow(): Flow[] {
  return UNIVERSE.flatMap((symbol) => {
    const f = stockFlow(symbol);
    return f ? [{ symbol, net: f.buyUsd - f.sellUsd, big: f.largeBuyUsd - f.largeSellUsd, usd: f.usd }] : [];
  }).sort((a, b) => b.net - a.net);
}

const FRESH_MS = 30_000; // a snapshot younger than this is served as is
const SAVE_MS = 5 * 60_000;
const KEEP = "stockport:read:v1";
const snap = globalThis as unknown as { __read?: { at: number; r: MarketRead }; __readBuild?: Promise<MarketRead | undefined>; __readBoot?: Promise<void>; __readSaved?: { at: number; what: string } };

/** The last finished cards, saved outside the server: loaded before the first visitor is answered. */
export function loadSavedRead(): Promise<void> {
  return (snap.__readBoot ??= recall<MarketRead>(KEEP).then((r) => {
    const cards = (r?.cards ?? []).filter((c) => c.at && !c.line.startsWith("Reported by") && Date.now() - c.at < CARRY_MS);
    if (snap.__read || !r || !cards.length) return;
    // `at: 0` marks it as old, so it is shown at once and renewed straight away.
    snap.__read = { at: 0, r: { cards: carry(cards, [], Date.now(), { agent: false }), asOf: r.asOf } };
    note(`showing ${snap.__read.r.cards.length} saved cards while new ones are prepared`);
  }));
}

/** Save when a card changes, otherwise every 5 minutes. */
function save(r: MarketRead) {
  const what = r.cards.map((c) => `${c.id}${c.headline}`).join("|");
  const last = snap.__readSaved;
  if (last && last.what === what && Date.now() - last.at < SAVE_MS) return;
  snap.__readSaved = { at: Date.now(), what };
  void remember(KEEP, r, CARRY_MS / 1000);
}

/** Rebuild once, shared by every caller that asks at the same time. */
function rebuild(): Promise<MarketRead | undefined> {
  snap.__readBuild ??= loadSavedRead()
    .then(() => buildMarketRead())
    .then((r) => {
      if (r?.cards.length) {
        snap.__read = { at: Date.now(), r };
        save(r);
      }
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
 * The cards, always from memory: a visitor never waits for a rebuild while there is anything to show.
 * instrumentation.ts loads the saved cards before the server answers and renews them every 30 seconds, visitors or not.
 */
export async function getMarketRead(): Promise<MarketRead | undefined> {
  await loadSavedRead();
  const s = snap.__read;
  if (!s) return rebuild();
  if (Date.now() - s.at >= FRESH_MS) void rebuild();
  return s.r;
}

/** Force a rebuild now (used by the warm loop and the warm route). */
export const warmMarketRead = rebuild;

const held = new Set<string>();
/** Said once a day, not every 30 seconds. */
function heldBack(what: string) {
  const key = `${new Date().toDateString()} ${what}`;
  if (held.has(key)) return;
  if (held.size > 200) held.clear();
  held.add(key);
  note(what);
}

async function buildMarketRead(now = Date.now()): Promise<MarketRead | undefined> {
  const session = sessionAt(now);
  // Each pass reads the next blocks of pool trades, in the background.
  void slow<PoolRef[]>("pools", mainPools)
    .then((p) => p && readPoolFlow(p))
    .catch((e) => note(`pool trades: ${(e as Error).message.slice(0, 160)}`));
  const [moves, agent, corp] = await Promise.all([
    slow<Moves>(`moves-${session === "open"}`, () => sessionMoves()), // the open and the close each start with fresh numbers
    slow<AgentReport>("agent", () => getAgentReport()),
    slow<CorpActionStatus[]>("corp", () => corpActionStatuses(STOCK_RESERVES.map((r) => ({ symbol: r.symbol, token: r.token })))),
  ]);
  // Right after a start the loan scan needs several passes: don't wait 5 minutes between them.
  const scan = slowCache.get("agent");
  if (agent && !agent.scanReady && scan) scan.at = Math.min(scan.at, Date.now() - SLOW_MS);
  const cards: ReadCard[] = [];
  // 0 · The morning's moves, until the US market opens.
  const early = session === "pre-market" ? await slow("premarket", () => preMarketMoves()) : undefined;
  if (early) cards.push(preMarketCard(early, now));
  const intraday = moves?.live && intradayCard(moves.list.map((m) => ({ symbol: m.symbol, name: companyName(m.symbol), ticker: tick(m.symbol), d1: m.d1 })));
  if (intraday) cards.push(intraday);
  const p1 = (x: number) => `${(Math.abs(x) * 100).toFixed(1)}%`;

  // Stories wait for the first full day of Base trades (about 2 minutes after a start), so they can include them.
  const flow = moneyFlow();
  const ready = flow.length > 0 || process.uptime() > 100;
  const [market, why] = moves && ready ? await Promise.all([marketStory(moves), whyMoving(moves)]) : [undefined, []];
  const said = moves?.live ? "intraday" : moves?.when;
  const short = (x: string) => (x.length < 170 ? x : `${x.slice(0, x.lastIndexOf(" ", 165))}…`);

  // 1 · What is driving the market, then its biggest movers.
  if (market && moves) {
    cards.push({
      id: "market",
      kind: "market",
      tone: "white",
      tag: moves.live ? "Market, intraday" : `The market ${moves.when}`,
      headline: market.headline!,
      line: market.text!,
      checked: market.checked,
      source: "",
      sources: market.sources,
      share: `${market.headline}. ${short(market.text!)}`,
      cta: { href: "/markets", label: "See Markets" },
    });
  }
  for (const w of why) {
    cards.push({
      id: w.id,
      kind: "why",
      tone: w.d1 > 0 ? "green" : "red",
      tag: `${tick(w.symbol)} ${signed(w.d1)} ${said}`,
      headline: w.headline!,
      line: w.text!,
      checked: w.checked,
      source: "",
      sources: w.sources,
      share: `${tick(w.symbol)} ${signed(w.d1)} ${said}: ${w.headline}. ${short(w.text!)}`,
      cta: buy(w.symbol),
      ...(hasThesis(w.symbol) && { more: { href: `/stocks/${w.symbol.toLowerCase()}#thesis`, label: "Bull vs bear" } }),
    });
  }

  // 2 · Which way whales lean on Base, around the clock. The stock's price there counts while the reference stands still.
  const shut = marketClosed(now);
  for (const l of topLeans(UNIVERSE.map((s) => leanOf(s, stockFlow(s), stockFlow(s, 4))))) {
    const pct = shut ? agent?.drift?.find((d) => d.symbol === l.symbol)?.pct : undefined;
    cards.push(onchainCard(l, companyName(l.symbol), tick(l.symbol), session, pct, await onchainWhy(l)));
  }

  // 2b · Where money is moving on Base.
  const into = flow.find((f) => f.net >= 10_000);
  const outOf = [...flow].reverse().find((f) => f.net <= -10_000);
  const lead = into ?? outOf;
  if (lead) {
    const total = flow.reduce((s, f) => s + f.usd, 0);
    const second = outOf && flow.filter((f) => f.net <= -10_000 && f.symbol !== outOf.symbol).at(-1);
    // Whales and retail on opposite sides is the part worth knowing.
    const split = flow.filter((f) => Math.abs(f.big) >= 50_000 && Math.sign(f.big) !== Math.sign(f.net)).sort((a, b) => Math.abs(b.big) - Math.abs(a.big))[0];
    const line = [
      into && outOf
        ? `${companyName(into.symbol)} leads with a net inflow of ${usd(into.net)} over 24 hours. ${companyName(outOf.symbol)} has the largest net outflow, ${usd(-outOf.net)}${second ? `, then ${companyName(second.symbol)} with ${usd(-second.net)}` : ""}.`
        : into
          ? `${companyName(into.symbol)} has the largest net inflow over 24 hours, ${usd(into.net)}.`
          : `Net outflows across the board over 24 hours. ${companyName(outOf!.symbol)} leads with ${usd(-outOf!.net)}.`,
      split ? `Whales and retail are split on ${companyName(split.symbol)}: whale trades ($10K+) net ${split.big > 0 ? "bought" : "sold"} ${usd(Math.abs(split.big))} while retail ${split.big > 0 ? "sold" : "bought"}.` : "",
      `24h volume: ${usd(total)}.`,
    ]
      .filter(Boolean)
      .join(" ");
    const headline = into && outOf ? `Rotation on Base: out of ${companyName(outOf.symbol)}, into ${companyName(into.symbol)}` : into ? `${companyName(into.symbol)} leads net inflows on Base` : `Risk-off on Base: ${companyName(outOf!.symbol)} leads net outflows`;
    cards.push({ id: "flow", kind: "flow", tone: "blue", tag: "Net flows, 24h", headline, line, source: "Every swap in the main pools", share: `${headline}. ${short(line)}`, cta: buy(lead.symbol) });
  }

  // 3 · What usually happens next, from past sessions.
  const hint = moves && nextHint(moves, now);
  if (hint) {
    const { symbol, p, base, lo, hi, target } = hint;
    const name = companyName(symbol);
    const dayName = new Date(target).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" });
    const what = p.kind === "weekday" ? `${dayName} sessions` : p.kind === "afterDrop" ? "sessions after a 3%+ sell-off" : "sessions after a 3%+ rally";
    cards.push({
      id: "hint",
      kind: "hint",
      tone: "yellow",
      tag: p.kind === "weekday" ? "Seasonality" : "Historical pattern",
      headline: p.kind === "weekday" ? `${name} seasonality: how it trades on a ${dayName}` : `How ${name} trades after a ${p.kind === "afterDrop" ? "sell-off" : "rally"}`,
      line:
        `It closed higher on ${p.up} of its last ${p.n} ${what}, a win rate of ${Math.round((p.up / p.n) * 100)}% against a ${Math.round(p.baseUp * 100)}% baseline. ` +
        `The typical range puts ${dayName}'s close between ${price(lo)} and ${price(hi)}, from a last close of ${price(base)}. Small sample size, not a forecast.`,
      source: "Closing prices from Chainlink since August",
      share: `${name} closed higher on ${p.up} of its last ${p.n} ${what}. Backtested on onchain closing prices on @base. Past performance, not a forecast.`,
      cta: buy(symbol),
    });
  }

  // 4 · What Base traders pay before the open: while US markets are closed the reference price stands still, the
  // pools keep trading.
  const gapTop = agent?.drift?.[0];
  if (shut && !early && gapTop && Math.abs(gapTop.pct) >= 0.5) {
    const sym = tick(gapTop.symbol);
    const above = gapTop.pct > 0;
    const others = (agent?.drift ?? []).slice(1).filter((d) => Math.abs(d.pct) >= 0.5).slice(0, 2).map((d) => `${tick(d.symbol)} ${d.pct > 0 ? "+" : "-"}${Math.abs(d.pct).toFixed(1)}%`);
    cards.push({
      id: "gap",
      kind: "gap",
      tone: above ? "green" : "red",
      tag: above ? "Premium to close" : "Discount to close",
      headline: `${sym} trades at a ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "premium" : "discount"} on Base`,
      line:
        `US markets are closed, but ${sym} keeps trading onchain, ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "above" : "below"} its last close.` +
        (others.length ? ` Also: ${others.join(", ")}.` : "") +
        ` If it holds, that points to a gap ${above ? "up" : "down"} at the open. Not a forecast.`,
      source: "Base pool prices vs Chainlink reference",
      share: `US markets are closed, but ${sym} keeps trading on @base: at a ${Math.abs(gapTop.pct).toFixed(1)}% ${above ? "premium" : "discount"} to the last close. Live on Stock Port.`,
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
  const daysShut = `${gapB.days} ${gapB.days === 1 ? "day" : "days"}`;
  if (gapB.inside || hours <= 48) cards.push({
    id: "weekend",
      kind: "weekend",
    tone: "cerulean",
    tag: gapB.inside ? "Markets are closed" : gapB.holiday ? "Holiday warning" : "Weekend warning",
    headline: gapB.inside ? `US stock markets open again in ${when}` : `US stock markets shut for ${daysShut} in ${when}`,
    line: gapB.inside
      ? "Prices can gap up or down at the opening bell. If your stocks are collateral, keep Loan Guard on until then."
      : "Prices can gap up or down when trading resumes. If your stocks are collateral, turn on Loan Guard first.",
    source: "US market hours",
    share: gapB.inside
      ? `US stock markets open again in ${when}, and prices can gap at the open. My loan against tokenized stocks on @base is protected with Stock Port.`
      : `US stock markets shut for ${daysShut} in ${when}. Prices can gap when they reopen. Protect your loan against tokenized stocks on @base with Stock Port.`,
    cta: { href: "/protect#guard", label: "Turn on Loan Guard" },
  });


  // The last gate: nothing a model wrote goes out unchecked or after its event has passed.
  const fresh = cards.filter((c) => (c.kind !== "market" && c.kind !== "why") || (c.checked && !staleClaim(`${c.headline}. ${c.line}`, now))).map((c) => ({ ...c, headline: inTerms(c.headline), line: inTerms(c.line), share: inTerms(c.share), at: now }));
  const all = carry(snap.__read?.r.cards ?? [], fresh, now, {
    moves: moves && Object.fromEntries(moves.list.map((m) => [tick(m.symbol), m.d1])),
    agent: !!agent?.scanReady,
    live: session === "open",
    flow: flow.length > 0,
  });
  return { cards: inLine(inOrder(all, session), heldBack).slice(0, MAX_CARDS), asOf: now };
}

export async function getReadCard(id: string): Promise<{ card: ReadCard; asOf: number } | undefined> {
  const r = await getMarketRead().catch(() => undefined);
  const card = r?.cards.find((c) => c.id === id);
  return card && r ? { card, asOf: r.asOf } : undefined;
}
