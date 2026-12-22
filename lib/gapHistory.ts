/**
 * Pool price next to reference price for every stock, saved every 5 minutes. It is the history behind "what the pool
 * said over the weekend, and what the stock did at the open", which can't be rebuilt later from a free RPC.
 *
 * One Redis hash per UTC day (stockport:gaps:2026-12-22), field = the 5-minute slot, so two servers overlapping during
 * a deploy write the same field instead of a duplicate. Kept 120 days. Two commands per slot, 576 a day.
 * Off unless Upstash is set (lib/usageStore.ts). Never used by a trade.
 */
import { UNIVERSE } from "@/lib/baskets";
import { getPegHealth } from "@/lib/pegHealth";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { redis, storeOn } from "@/lib/usageStore";

export const SLOT_MS = 5 * 60_000;
const KEEP_S = 120 * 86_400;
export const gapKey = (ms: number) => `stockport:gaps:${new Date(ms).toISOString().slice(0, 10)}`;

/** [pool price, reference price, reference updated at (unix s), USDC in the pool]. */
export type GapSample = [number, number, number, number];

const round = (x: number) => Number(x.toPrecision(8));

export async function recordGaps(now = Date.now()): Promise<number> {
  if (!storeOn()) return 0;
  const all = await listTokenizedStocks();
  const pegs = await getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)));
  const row: Record<string, GapSample> = {};
  for (const p of pegs) {
    // A failed read is left out. It is never saved as zero.
    if (!p.poolPrice || !p.refPrice || !p.refUpdatedAt) continue;
    row[p.symbol] = [round(p.poolPrice), round(p.refPrice), Math.floor(p.refUpdatedAt / 1000), Math.round(p.poolUsdc ?? 0)];
  }
  const n = Object.keys(row).length;
  if (!n) throw new Error("no stock had both prices");
  const slot = Math.floor(now / SLOT_MS) * SLOT_MS;
  const key = gapKey(slot);
  await redis(["HSET", key, String(slot / 1000), JSON.stringify(row)]);
  await redis(["EXPIRE", key, String(KEEP_S)]);
  return n;
}

/** Started once from instrumentation.ts. */
export function startGapRecorder() {
  const g = globalThis as unknown as { __gapRec?: boolean };
  if (g.__gapRec || !storeOn()) return;
  g.__gapRec = true;
  const tick = () => void recordGaps().catch((e) => console.warn(`[gaps] not saved: ${String((e as Error).message).split("\n")[0].replace(/https?:\/\/\S+/g, "[url]")}`));
  setTimeout(() => {
    tick();
    setInterval(tick, SLOT_MS).unref?.();
  }, 20_000).unref?.();
}
