/** The 18 stocks on Veranta: prices, hours, leverage and funding. Read on the server, shared by every visitor. */
import { MAX_LEVERAGE, PERP_SYMBOLS, perpTicker, type PerpMarket } from "@/lib/perps";

const CATALOG = "https://prod-api.veranta.xyz/data/v2/trading";
const PRICE = (pair: number) => `https://feed-v3.veranta.xyz/v2/pairs/${pair}/price-update-data`;
const FRESH_MS = 8_000;
const KEEP_MS = 10 * 60_000;

type RawPair = {
  index: number;
  from: string;
  to: string;
  isPairListed?: boolean;
  leverages?: { minLeverage?: number; maxLeverage?: number };
  minLevPosUSDC?: number;
  pairOI?: number;
  pairMaxOI?: number;
  marginFee?: { long?: number; short?: number };
  fundingRate?: { long?: number; short?: number };
  additionalPairParams2?: { closeOnlyMode?: boolean };
  spreadP?: number;
  storagePairParams?: { lazerFeedId?: number };
  feed?: { attributes?: { symbol?: string; isOpen?: boolean; nextOpen?: number } };
};
type Cache = { at: number; list: PerpMarket[]; running?: Promise<PerpMarket[]> };
const g = globalThis as unknown as { __perps?: Cache; __perpsDay?: Map<string, { at: number; price: number }> };

async function json(url: string, ms = 8_000) {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`perps ${r.status}`);
  return r.json();
}

/** Exported for the browser too, which follows the price of the one stock on screen. */
export async function perpPrice(pair: number): Promise<number | undefined> {
  const d = await json(PRICE(pair)).catch(() => undefined);
  const p = Number(d?.pro?.price ?? d?.core?.price);
  return p > 0 ? p : undefined;
}

export type Candle = { time: number; open: number; high: number; low: number; close: number };
export type Interval = "5" | "15" | "60" | "240" | "D";
/** How far back each interval goes, in seconds. */
export const REACH: Record<Interval, number> = { "5": 4 * 86_400, "15": 10 * 86_400, "60": 30 * 86_400, "240": 90 * 86_400, D: 400 * 86_400 };
/** Candles for the chart, oldest first, times in unix seconds. */
export async function perpCandles(feed: string, interval: Interval, from: number, to = Math.floor(Date.now() / 1000)): Promise<Candle[]> {
  const q = new URLSearchParams({ symbol: feed, resolution: interval, from: String(from), to: String(to) });
  const rows = (await json(`https://feed-v3.veranta.xyz/v1/shims/tradingview/history?${q}`, 15_000)) as Candle[];
  const out = new Map<number, Candle>();
  for (const c of Array.isArray(rows) ? rows : []) if (c.close > 0) out.set(Math.floor(c.time / 1000), { ...c, time: Math.floor(c.time / 1000) });
  return [...out.values()].sort((a, b) => a.time - b.time);
}

/** The price 24 hours before the last trade. While the market is closed that is the last session's move, not a zero. Kept for ten minutes. */
async function dayAgo(symbol: string, feed: string) {
  const all = (g.__perpsDay ??= new Map());
  const hit = all.get(symbol);
  if (hit && Date.now() - hit.at < 600_000) return hit.price;
  const now = Math.floor(Date.now() / 1000);
  const rows = await perpCandles(feed, "60", now - 9 * 86_400, now).catch(() => []);
  const end = rows.at(-1)?.time ?? 0;
  const last = rows.findLast((c) => c.time <= end - 86_400);
  if (last) all.set(symbol, { at: Date.now(), price: last.close });
  return last?.close ?? hit?.price;
}

async function load(): Promise<PerpMarket[]> {
  const raw = await json(CATALOG);
  const infos = Object.values((raw?.data ?? raw)?.pairInfos ?? {}) as RawPair[];
  const last = new Map(g.__perps?.list.map((m) => [m.symbol, m.price]));
  const list = await Promise.all(
    PERP_SYMBOLS.map(async (symbol): Promise<PerpMarket | undefined> => {
      const p = infos.find((x) => x.from === perpTicker(symbol) && x.to === "USD" && x.isPairListed);
      if (!p || !p.leverages?.maxLeverage) return undefined;
      const cost = (side: "long" | "short") => (p.marginFee?.[side] ?? 0) + (p.fundingRate?.[side] ?? 0);
      const feed = p.feed?.attributes?.symbol ?? "";
      const [price, before] = await Promise.all([perpPrice(p.index), dayAgo(symbol, feed)]);
      return {
        symbol,
        pair: p.index,
        feed,
        live: p.storagePairParams?.lazerFeedId,
        price: price ?? last.get(symbol),
        before,
        interest: p.pairOI ?? 0,
        spread: p.spreadP ?? 0,
        minLev: p.leverages.minLeverage ?? 1,
        maxLev: Math.min(p.leverages.maxLeverage, MAX_LEVERAGE),
        minSize: p.minLevPosUSDC ?? 100,
        open: p.feed?.attributes?.isOpen === true,
        closeOnly: p.additionalPairParams2?.closeOnlyMode === true,
        maxTrades: Number((raw?.data ?? raw)?.maxTradesPerPair) || 40,
        nextOpen: p.feed?.attributes?.nextOpen,
        hourlyLong: cost("long"),
        hourlyShort: cost("short"),
        room: Math.max(0, (p.pairMaxOI ?? 0) - (p.pairOI ?? 0)),
      };
    }),
  );
  const out = list.filter((m): m is PerpMarket => !!m);
  if (!out.length) throw new Error("perps: no markets");
  return out;
}

/** Answers from memory while it is fresh, and from the last good list if Veranta doesn't answer. */
export async function getPerpMarkets(): Promise<PerpMarket[]> {
  const c = (g.__perps ??= { at: 0, list: [] });
  const age = Date.now() - c.at;
  if (age < FRESH_MS) return c.list;
  c.running ??= load()
    .then((list) => {
      c.list = list;
      c.at = Date.now();
      return list;
    })
    .finally(() => {
      c.running = undefined;
    });
  if (c.list.length && age < KEEP_MS) {
    c.running.catch(() => {});
    return c.list;
  }
  return c.running;
}

type Kept = { at: number; rows: Candle[]; running?: Promise<Candle[]> };
const charts = ((globalThis as unknown as { __perpCharts?: Map<string, Kept> }).__perpCharts ??= new Map());

/**
 * Server only: one stock's candles, kept in memory. Younger than 20 seconds they are used as they are. Older ones are
 * renewed, but nobody waits longer than a moment for that: the kept ones go out and the live stream adds the newest price.
 */
export async function chartCandles(symbol: string, interval: Interval): Promise<Candle[]> {
  const feed = (await getPerpMarkets()).find((m) => m.symbol === symbol)?.feed;
  if (!feed) return [];
  const key = `${symbol}:${interval}`;
  const hit: Kept = charts.get(key) ?? { at: 0, rows: [] };
  charts.set(key, hit);
  if (Date.now() - hit.at < 20_000) return hit.rows;
  const get = () => perpCandles(feed, interval, Math.floor(Date.now() / 1000) - REACH[interval]);
  hit.running ??= get()
    .catch(get)
    .then((rows) => {
      if (rows.length) {
        hit.rows = rows;
        hit.at = Date.now();
      }
      return hit.rows;
    })
    .finally(() => (hit.running = undefined));
  if (!hit.rows.length || Date.now() - hit.at > 15 * 60_000) return hit.running;
  hit.running.catch(() => {});
  return Promise.race([hit.running, new Promise<Candle[]>((r) => setTimeout(() => r(hit.rows), 700))]).catch(() => hit.rows);
}

/** Every stock's one hour chart, so the first visitor finds it ready. Run every few minutes by instrumentation.ts. */
export async function warmCharts() {
  for (const m of await getPerpMarkets()) await chartCandles(m.symbol, "60").catch(() => []);
}
