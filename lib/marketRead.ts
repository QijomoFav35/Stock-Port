/**
 * Market read: a set of live signal cards, built only from numbers we can show.
 * Sources, all live:
 * - Base onchain: Chainlink reference prices for every tokenized stock (lib/leaderboard.ts, refreshed every 5 min).
 * - Aave: supply rewards and USDC borrow cost from Aave's API (lib/aaveYield.ts, every 5 min).
 * - Crypto Fear & Greed index from alternative.me (free, no key; changes daily, checked every 30 min).
 * - US market clock (lib/marketClock.ts) for the weekend gap.
 * No AI, no price targets, labelled not financial advice.
 */
import { getBasketPulse, type BasketPulse } from "@/lib/basketPulse";
import { getLeaderboard } from "@/lib/leaderboard";
import { BASKETS } from "@/lib/baskets";
import { getEcoPulse, type EcoPulse } from "@/lib/ecoPulse";
import { getUsage, type UsageSummary } from "@/lib/usage";
import { getAgentReport, type AgentReport } from "@/lib/guardAgent";
import { STOCK_RESERVES } from "@/lib/aave";
import { corpActionStatuses, type CorpActionStatus } from "@/lib/corporateActions";

/** The loan scan and corporate actions change slowly: read them at most every 5 minutes for the cards, not on every 30s warm. */
const SLOW_MS = 300_000;
const slowCache = new Map<string, { at: number; value: unknown }>();
async function slow<T>(key: string, read: () => Promise<T>): Promise<T> {
  const hit = slowCache.get(key);
  if (hit && Date.now() - hit.at < SLOW_MS) return hit.value as T;
  const value = await read();
  slowCache.set(key, { at: Date.now(), value });
  return value;
}

/** Wait at most `ms` for slow onchain scans; they keep running in the background and the next visit gets the result. */
function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
}
const usd = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`);
const num = (x: number) => x.toLocaleString("en-US");
import { marketClosed } from "@/lib/marketClock";
import { longBreak } from "@/lib/marketSession";
import type { ReadCard } from "@/lib/readCards";

export type MarketRead = { cards: ReadCard[]; asOf: number };

const MAX_CARDS = 6;
/** Which cards win a spot when more than 6 apply, most useful first. */
const PRIORITY: ReadCard["kind"][] = ["flow", "port", "rotation", "now", "weekend", "aave", "mood", "hot", "earn", "fear"];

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

const FRESH_MS = 30_000; // a snapshot younger than this is served as is
const MAX_STALE_MS = 15 * 60_000; // older than this, wait for a rebuild instead of showing old numbers
const snap = globalThis as unknown as { __read?: { at: number; r: MarketRead }; __readBuild?: Promise<MarketRead | undefined> };

/** Rebuild once, shared by every caller that asks at the same time. */
function rebuild(): Promise<MarketRead | undefined> {
  snap.__readBuild ??= buildMarketRead()
    .then((r) => {
      if (r) snap.__read = { at: Date.now(), r };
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
  const [pulse, fg, board, eco, usage, agent, corp] = await Promise.all([
    getBasketPulse(),
    fearGreed(),
    getLeaderboard().catch(() => undefined),
    within<EcoPulse>(getEcoPulse(), 1500),
    within<UsageSummary>(getUsage(), 1500),
    within<AgentReport>(slow("agent", () => getAgentReport()), 1500),
    within<CorpActionStatus[]>(slow("corp", () => corpActionStatuses(STOCK_RESERVES.map((r) => ({ symbol: r.symbol, token: r.token })))), 1500),
  ]);
  const baskets = pulse.baskets.filter((b) => b.covered > 0);
  const asOf = pulse.asOf;
  if (baskets.length < 2) return undefined;
  const cards: ReadCard[] = [];
  const sorted = [...baskets].sort((a, b) => b.d7 - a.d7);
  const leader = sorted[0];
  const laggard = sorted[sorted.length - 1];
  const up = baskets.filter((b) => b.d7 > 0).length;
  const n = baskets.length;
  const avg7 = baskets.reduce((s, b) => s + b.d7, 0) / n;

  // Every card is written so a 10-year-old gets it from the headline alone. Words change with the numbers.
  const p1 = (x: number) => `${(Math.abs(x) * 100).toFixed(1)}%`;

  // A · Onchain today: every tokenized stock transfer on Base in the last 24 hours (shown once the full day is read).
  if (eco?.ready && eco.transfers > 0) {
    cards.push({
      kind: "flow",
      tone: "blue",
      tag: "Onchain today",
      headline: `${usd(eco.usd)} of tokenized stocks moved on Base in 24 hours`,
      line: `${num(eco.transfers)} transfers by ${num(eco.wallets)} wallets.${eco.top ? ` ${eco.top.symbol} moved the most, about ${usd(eco.top.usd)}.` : ""}`,
      source: "Read from Base, every transfer",
      share: `${usd(eco.usd)} of tokenized stocks moved on @base in the last 24 hours: ${num(eco.transfers)} transfers by ${num(eco.wallets)} wallets${eco.top ? `, led by ${eco.top.symbol}` : ""}. Read live onchain on Stock Port.`,
    });
  }

  // B · Aave today: txs on the Aave V4 spoke where tokenized stocks are lent and borrowed.
  if (eco?.ready && eco.aaveTxs > 0) {
    cards.push({
      kind: "aave",
      tone: "white",
      tag: "Aave today",
      headline: `${num(eco.aaveTxs)} Aave moves on tokenized stocks in 24 hours`,
      line: `${num(eco.aaveWallets)} wallets lent, borrowed, repaid or withdrew against their stocks on Aave on Base.`,
      source: "Read from Base, Aave's own contract",
      share: `${num(eco.aaveTxs)} Aave moves on tokenized stocks on @base in the last 24 hours, by ${num(eco.aaveWallets)} wallets. Borrow against your stocks with Stock Port.`,
      cta: { href: "/borrow", label: "Borrow against stocks" },
    });
  }

  // C · On Stock Port today: our own txs, verified onchain by Builder Code.
  const today = usage?.configured ? usage.last24h : undefined;
  if (today && today.txs > 0) {
    const parts = [
      today.byKind.trade ? `${today.byKind.trade} ${today.byKind.trade === 1 ? "buy or switch" : "buys and switches"}` : "",
      today.byKind.borrow ? `${today.byKind.borrow} ${today.byKind.borrow === 1 ? "loan" : "loans"}` : "",
      today.byKind.guard ? `${today.byKind.guard} ${today.byKind.guard === 1 ? "Loan Guard action" : "Loan Guard actions"}` : "",
      today.byKind.autopilot ? `${today.byKind.autopilot} ${today.byKind.autopilot === 1 ? "AutoPilot move" : "AutoPilot moves"}` : "",
      today.byKind.spend ? `${today.byKind.spend} ${today.byKind.spend === 1 ? "Spend Agent pay" : "Spend Agent pays"}` : "",
      today.byKind.crew ? `${today.byKind.crew} ${today.byKind.crew === 1 ? "community action" : "community actions"}` : "",
    ].filter(Boolean);
    cards.push({
      kind: "port",
      tone: "cerulean",
      tag: "On Stock Port today",
      headline: `${num(today.wallets)} ${today.wallets === 1 ? "wallet" : "wallets"} made ${num(today.txs)} ${today.txs === 1 ? "move" : "moves"} on Stock Port in 24 hours`,
      line: `${parts.join(", ")}. Every one is checked onchain, nothing is self-reported.`,
      source: "Read from Base, Builder Code txs",
      share: `${num(today.wallets)} wallets made ${num(today.txs)} moves on Stock Port in the last 24 hours, all verified onchain on @base.`,
      cta: { href: "/stats", label: "See onchain stats" },
    });
  }

  // 0 · Right now: the biggest single-stock move in the last 24 hours, straight from the onchain price feeds.
  const closedNow = marketClosed(now);
  const movers = (board?.stocks ?? []).filter((s) => Number.isFinite(s.d1)).sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1));
  const top = movers[0];
  if (top && Math.abs(top.d1) >= 0.001) {
    const sym = top.symbol.replace(/c$/, "");
    const inB = BASKETS.filter((b) => b.legs.some((l) => l.symbol === top.symbol)).map((b) => b.name);
    const upNow = top.d1 > 0;
    const others = movers.slice(1, 3).map((s) => `${s.symbol.replace(/c$/, "")} ${s.d1 >= 0 ? "+" : "-"}${p1(s.d1)}`);
    cards.push({
      kind: "now",
      tone: upNow ? "green" : "red",
      tag: closedNow ? "Last trading day" : "Right now",
      headline: `${sym} is ${upNow ? "up" : "down"} ${p1(top.d1)} in the last 24 hours`,
      line:
        `That's the biggest move of any stock we track${closedNow ? " before markets closed" : " today"}.` +
        (inB.length ? ` It's in ${inB.join(" and ")}.` : "") +
        (others.length ? ` Next biggest: ${others.join(", ")}.` : ""),
      source: "Live prices from Base",
      share: `${sym} is ${upNow ? "up" : "down"} ${p1(top.d1)} in the last 24 hours, the biggest move among tokenized stocks on @base. Live onchain on Stock Port.`,
      cta: inB.length ? { href: `/baskets?basket=${BASKETS.find((b) => b.name === inB[0])!.id}#desk`, label: `See ${inB[0]}` } : undefined,
    });
  }

  const tick = (s: string) => s.replace(/c$/, "");
  // 0b · Is the money behind the biggest move? Today's top price mover against the 24 hour onchain flow.
  if (top && Math.abs(top.d1) >= 0.01 && eco?.ready && eco.top && eco.usd > 0) {
    const sym = tick(top.symbol);
    const same = tick(eco.top.symbol) === sym; // eco.top.symbol is already without the trailing "c"
    const share = eco.top.usd / eco.usd;
    cards.push({
      kind: "backed",
      tone: same ? (top.d1 > 0 ? "green" : "red") : "white",
      tag: "Behind the move",
      headline: same
        ? `${sym}'s ${top.d1 > 0 ? "rise" : "drop"} comes with the most money moved`
        : `${sym} moved the most, but the money went to ${tick(eco.top.symbol)}`,
      line: same
        ? `${sym} is ${top.d1 > 0 ? "up" : "down"} ${p1(top.d1)} and also had the most onchain flow: ${usd(eco.top.usd)}, ${Math.round(share * 100)}% of all tokenized stock transfers on Base in 24 hours.`
        : `${sym} is ${top.d1 > 0 ? "up" : "down"} ${p1(top.d1)}, but ${tick(eco.top.symbol)} drew the most onchain flow: ${usd(eco.top.usd)} of ${usd(eco.usd)} moved on Base in 24 hours. A move with little money behind it can turn faster.`,
      source: "Live prices and every transfer, read from Base",
      share: same
        ? `${sym} ${top.d1 > 0 ? "+" : "-"}${p1(top.d1)} in 24 hours, and the most onchain money moved with it: ${usd(eco.top.usd)} on @base. Live on Stock Port.`
        : `${sym} ${top.d1 > 0 ? "+" : "-"}${p1(top.d1)} in 24 hours, but the onchain money went to ${tick(eco.top.symbol)} (${usd(eco.top.usd)} on @base). Live on Stock Port.`,
    });
  }
  // 0c · What the onchain market expects at the open: while US markets are closed the reference price stands still,
  // the Base pools keep trading. The gap is what traders are paying now, not our forecast.
  const gapTop = agent?.drift?.[0];
  if (closedNow && gapTop && Math.abs(gapTop.pct) >= 0.5) {
    const sym = tick(gapTop.symbol);
    const above = gapTop.pct > 0;
    const others = (agent?.drift ?? []).slice(1).filter((d) => Math.abs(d.pct) >= 0.5).slice(0, 2).map((d) => `${tick(d.symbol)} ${d.pct > 0 ? "+" : "-"}${Math.abs(d.pct).toFixed(1)}%`);
    cards.push({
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
      cta: { href: "/markets", label: "See every gap" },
    });
  }
  // 0d · What a further drop would put at risk: open stock loans on Aave close to liquidation, if their stocks fall together.
  const loans = agent?.loans ?? [];
  if (loans.length) {
    const dropToLiq = (h: number) => (h > 1 ? 1 - 1 / h : 0);
    const near = loans.filter((l) => dropToLiq(l.health) <= 0.1);
    const nearUsd = near.reduce((s, l) => s + l.debtUsd, 0);
    const closest = [...loans].sort((a, b) => a.health - b.health)[0];
    const unguarded = near.filter((l) => !l.guarded).length;
    if (near.length) {
      cards.push({
        kind: "risk",
        tone: "yellow",
        tag: "At risk",
        headline: `${near.length} stock ${near.length === 1 ? "loan is" : "loans are"} within a 10% drop of liquidation`,
        line: `${usd(nearUsd)} borrowed against tokenized stocks on Aave could be liquidated if their stocks fall 10% together. The closest needs only a ${p1(dropToLiq(closest.health))} drop.${unguarded ? ` ${unguarded} of them ${unguarded === 1 ? "has" : "have"} no Loan Guard.` : ""}`,
        source: "Every open stock loan, read from Aave on Base",
        share: `${near.length} tokenized stock ${near.length === 1 ? "loan sits" : "loans sit"} within a 10% drop of liquidation on Aave on @base (${usd(nearUsd)} borrowed). Loan Guard repays before that happens. Live on Stock Port.`,
        cta: { href: "/borrow", label: "Turn on Loan Guard" },
      });
    }
  }
  // 0e · Coming up: a corporate action Coinbase has scheduled onchain for a stock (a split or similar), in the next 7 days.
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
      cta: { href: "/markets", label: "See Markets" },
    });
  }
  // 1 · This week: are stocks up or down?
  const mood = up * 3 >= n * 2 && avg7 > 0 ? "up" : up * 3 <= n && avg7 < 0 ? "down" : "flat";
  const moodHead =
    mood === "up"
      ? avg7 >= 0.03
        ? "Stocks had a strong week"
        : "Stocks are up this week"
      : mood === "down"
        ? avg7 <= -0.03
          ? "Stocks had a rough week"
          : "Stocks are down this week"
        : "Stocks went sideways this week";
  const upToday = baskets.filter((b) => b.d1 > 0).length;
  const avgWords = avg7 >= 0 ? `gained ${p1(avg7)}` : `lost ${p1(avg7)}`;
  cards.push({
    kind: "mood",
    tone: mood === "up" ? "green" : mood === "down" ? "red" : "white",
    tag: "This week",
    headline: moodHead,
    line: `${up} of our ${n} stock baskets went up in the last 7 days. On average they ${avgWords}. Today ${upToday} of ${n} are up.`,
    source: "Live prices from Base",
    share: `${moodHead}: ${up} of ${n} tokenized stock baskets went up in the last 7 days and on average they ${avgWords}. Live onchain on @base with Stock Port.`,
  });

  // 2 · Best basket this week
  const why = leader.read[0]?.split(". ")[0]?.replace(" did the most over 7 days", " helped the most");
  const allDown = leader.d7 < 0;
  const hotHead = allDown ? `Every basket fell. ${leader.name} fell the least` : `${leader.name} is up ${p1(leader.d7)} this week`;
  cards.push({
    kind: "hot",
    tone: "blue",
    tag: "Best basket this week",
    headline: hotHead,
    line: allDown
      ? `${leader.name} lost only ${p1(leader.d7)} in 7 days, less than any other basket.`
      : `No other basket did better in the last 7 days.${why ? ` ${why}.` : ""}`,
    source: "Live prices from Base",
    share: allDown
      ? `Every tokenized stock basket fell this week. ${leader.name} fell the least, only ${p1(leader.d7)}. Live onchain on @base with Stock Port.`
      : `${leader.name} is the best tokenized stock basket this week, up ${p1(leader.d7)} in 7 days. Live onchain on @base with Stock Port.`,
    cta: { href: `/baskets?basket=${leader.id}#desk`, label: `See ${leader.name}` },
  });

  // 3 · Switch idea (only when one basket clearly beat another)
  const spread = leader.d7 - laggard.d7;
  if (spread >= 0.03 && leader.d30 > 0 && leader.id !== laggard.id) {
    cards.push({
      kind: "rotation",
      tone: "yellow",
      tag: "Switch idea",
      headline: `${leader.name} beat ${laggard.name} by ${p1(spread)} this week`,
      line: `Holding ${laggard.name}? You can switch to ${leader.name} in one step. Today so far: ${leader.name} ${leader.d1 >= 0 ? "+" : "-"}${p1(leader.d1)}, ${laggard.name} ${laggard.d1 >= 0 ? "+" : "-"}${p1(laggard.d1)}. This looks back, it can't see the future.`,
      source: "Based on the last 7 and 30 days",
      share: `${leader.name} beat ${laggard.name} by ${p1(spread)} this week. Switching between tokenized stock baskets takes one step on @base with Stock Port. Not financial advice.`,
      cta: { href: `/baskets?mode=rotate&basket=${leader.id}&from=${laggard.id}#desk`, label: "Switch now" },
    });
  }

  // 4 · The next long break (weekend or holiday), on NYSE hours
  const gapB = longBreak(now);
  const hours = Math.max(1, Math.round(((gapB.inside ? gapB.opensAt : gapB.closesAt) - now) / 3600_000));
  const when = hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const shut = `${gapB.days} ${gapB.days === 1 ? "day" : "days"}`;
  cards.push({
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
    cta: { href: "/borrow#guard", label: "Turn on Loan Guard" },
  });

  // 5 · Crypto mood (Fear & Greed)
  if (fg) {
    const v = fg.value;
    const feel = v < 25 ? "very scared" : v < 45 ? "scared" : v <= 55 ? "calm" : v <= 75 ? "greedy" : "very greedy";
    cards.push({
      kind: "fear",
      tone: "white",
      tag: "Crypto mood today",
      headline: `Crypto traders are ${feel} (${v} out of 100)`,
      line: "0 means very scared, 100 means very greedy. This is the Fear & Greed score that crypto traders check every day.",
      source: "Updated daily",
      share: `Crypto traders are ${feel} today: Fear & Greed is ${v} out of 100. Tokenized stocks on @base, live on Stock Port.`,
      meter: Math.min(100, Math.max(0, v)),
    });
  }

  // 6 · Extra income on Aave
  const earners = baskets.filter((b) => b.earnShare > 0).sort((a, b) => b.earnApy / b.earnShare - a.earnApy / a.earnShare);
  const e: BasketPulse | undefined = earners[0];
  if (e && e.earnApy > 0) {
    const apy = e.earnApy / e.earnShare;
    cards.push({
      kind: "earn",
      tone: "lime",
      tag: "Extra income",
      headline: `Earn ${(apy * 100).toFixed(1)}% a year on ${e.name}`,
      line: `Deposit your ${e.name} stocks on Aave from the Borrow page (no loan needed) and get paid in USDC, on top of any price gain${e.earnShare < 0.99 ? ` (${Math.round(e.earnShare * 100)}% of the basket earns this)` : ""}.${e.earnEnds ? ` This reward ends ${day(e.earnEnds)}.` : ""}`,
      source: "Live from Aave",
      share: `Lending ${e.name} tokenized stocks on Aave pays about ${(apy * 100).toFixed(1)}% a year in USDC right now, on top of any price gain. On @base via Stock Port. Not financial advice.`,
    });
  }

  // At most 6 cards. When more apply, keep the most useful right now (onchain activity and the switch idea first,
  // the crypto mood last) and show them in their usual order.
  const keep = new Set([...cards].sort((x, y) => PRIORITY.indexOf(x.kind) - PRIORITY.indexOf(y.kind)).slice(0, MAX_CARDS));
  return { cards: cards.filter((c) => keep.has(c)), asOf };
}

export async function getReadCard(kind: string): Promise<{ card: ReadCard; asOf: number } | undefined> {
  const r = await getMarketRead().catch(() => undefined);
  const card = r?.cards.find((c) => c.kind === kind);
  return card && r ? { card, asOf: r.asOf } : undefined;
}
