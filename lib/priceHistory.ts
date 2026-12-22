/**
 * Daily closing prices for each stock, read from the Chainlink feed on Base: the same prices our trades are checked
 * against, so anyone can recompute every pattern we show. The feeds started in Aug 2026, so history is short and every
 * claim built on it carries its sample size.
 *
 * The first read of a stock looks up every close. After that only new days are read. Saved in Upstash when it is set,
 * otherwise in memory.
 */
import { getAddress } from "viem";
import { feedFor } from "@/lib/aerodrome";
import { MASK, readAll, roundAbi, runSearches, type Search } from "@/lib/leaderboard";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { pastCloses } from "@/lib/marketSession";
import { redis, storeOn } from "@/lib/usageStore";

/** [closing time in unix seconds, price], oldest first. */
export type Close = [number, number];

const MAX_DAYS = 250;
const LAUNCH = Date.parse("2026-08-24T00:00:00Z");
const g = globalThis as unknown as { __closes?: Map<string, Close[]>; __closesBusy?: Map<string, Promise<Close[]>> };
const mem = (g.__closes ??= new Map());
const busy = (g.__closesBusy ??= new Map());
const key = (symbol: string) => `stockport:closes:v1:${symbol}`;

async function read(symbol: string): Promise<Close[]> {
  let have = mem.get(symbol);
  if (!have && storeOn()) {
    const raw = await redis(["GET", key(symbol)]).catch(() => null);
    if (raw) have = JSON.parse(String(raw)) as Close[];
  }
  have ??= [];
  const last = have.at(-1)?.[0] ?? 0;
  const now = Date.now();
  const days = Math.min(MAX_DAYS, Math.ceil(((now - LAUNCH) / 86_400_000) * (5 / 7)));
  const want = pastCloses(now, days).map((ms) => Math.floor(ms / 1000)).filter((s) => s > last && s * 1000 > LAUNCH);
  if (want.length) {
    const token = (await listTokenizedStocks()).find((t) => t.symbol === symbol);
    const feed = token && (await feedFor(symbol, getAddress(token.contract_address)));
    if (!feed) return have;
    const [head] = await readAll([{ address: feed, abi: roundAbi, functionName: "latestRoundData" }]);
    if (head.status !== "success") return have;
    const [id, answer, , updatedAt] = head.result;
    const [first] = await readAll([{ address: feed, abi: roundAbi, functionName: "getRoundData", args: [((id >> 64n) << 64n) | 1n] }]);
    const born = first.status === "success" ? Number(first.result[3]) : Infinity;
    const searches: Search[] = want
      .filter((ts) => ts >= born)
      .map((ts) =>
        Number(updatedAt) <= ts
          ? { feed, phase: id >> 64n, ts, lo: id & MASK, hi: (id & MASK) + 1n, loAnswer: answer }
          : { feed, phase: id >> 64n, ts, lo: 0n, hi: id & MASK },
      );
    for (let i = 0; i < searches.length; i += 12) await runSearches(searches.slice(i, i + 12));
    // A close we could not read ends the list there, so a gap is never mistaken for a one-day move.
    const add: Close[] = [];
    for (const s of searches) {
      if (!s.loAnswer || s.loAnswer <= 0n) {
        if (add.length || have.length) break;
        continue;
      }
      add.push([s.ts, Number(s.loAnswer) / 1e8]);
    }
    have = [...have, ...add].slice(-MAX_DAYS);
    if (add.length && storeOn()) await redis(["SET", key(symbol), JSON.stringify(have)]).catch(() => undefined);
  }
  mem.set(symbol, have);
  return have;
}

export function getCloses(symbol: string): Promise<Close[]> {
  let p = busy.get(symbol);
  if (!p) busy.set(symbol, (p = read(symbol).finally(() => busy.delete(symbol))));
  return p;
}
