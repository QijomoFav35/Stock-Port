/**
 * Who is trading each stock on Base: every swap in the stock's main pool over the last 24 hours, read from the pool's
 * own Swap events. The USDC side of the swap gives the exact dollars, and adding or removing liquidity isn't counted.
 * Swaps inside one transaction are netted, so a bot that buys and sells in the same transaction counts as nothing.
 *
 * Kept as half-hour totals, not single trades, so a busy day takes a few kilobytes of memory. Each pass reads only new
 * blocks. Free nodes take at most 10 addresses in one log request.
 */
import { parseAbiItem, type Address } from "viem";
import { logsClient } from "@/lib/usage";
import { blocksFor } from "@/lib/blockTime";
import { recall, remember } from "@/lib/keep";
import { USDC_BASE } from "@/lib/constants";

const SWAP = parseAbiItem("event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)");
const KEEP = "stockport:flow:v1";
export const LARGE_USD = 10_000;
const MAX_STEP = 10_000n;
const MIN_STEP = 100n;
const BUDGET_MS = 12_000;

export type PoolRef = { symbol: string; token: Address; pool: Address };
export type StockFlow = { usd: number; buyUsd: number; sellUsd: number; trades: number; largeBuys: number; largeSells: number; largeBuyUsd: number; largeSellUsd: number };
const none = (): StockFlow => ({ usd: 0, buyUsd: 0, sellUsd: 0, trades: 0, largeBuys: 0, largeSells: 0, largeBuyUsd: 0, largeSellUsd: 0 });

type State = { key: string; cursor: bigint; head: bigint; window: bigint; step: bigint; slots: Map<string, StockFlow>; saved?: number; running?: Promise<void> };
const g = globalThis as unknown as { __flow?: State };
const lower = (s: string) => s.toLowerCase();

/** Dollars into the pool per transaction and stock: above zero the transaction bought the stock, below it sold. */
export function addSwaps(slots: Map<string, StockFlow>, swaps: { symbol: string; tx: string; slot: number; usd: number }[]) {
  const net = new Map<string, { symbol: string; slot: number; usd: number }>();
  for (const s of swaps) {
    const k = `${s.tx}|${s.symbol}`;
    const row = net.get(k) ?? { symbol: s.symbol, slot: s.slot, usd: 0 };
    row.usd += s.usd;
    net.set(k, row);
  }
  for (const { symbol, slot, usd } of net.values()) {
    const size = Math.abs(usd);
    if (size < 1) continue;
    const k = `${slot}|${symbol}`;
    const f = slots.get(k) ?? none();
    f.usd += size;
    f.trades++;
    if (usd > 0) f.buyUsd += size;
    else f.sellUsd += size;
    if (size >= LARGE_USD) {
      f[usd > 0 ? "largeBuys" : "largeSells"]++;
      f[usd > 0 ? "largeBuyUsd" : "largeSellUsd"] += size;
    }
    slots.set(k, f);
  }
}

/** Read the next blocks. Safe to call often: one pass runs at a time. */
export async function readPoolFlow(pools: PoolRef[]): Promise<void> {
  if (!pools.length) return;
  const key = pools.map((p) => lower(p.pool)).sort().join();
  let st = g.__flow;
  if (!st || st.key !== key) {
    // Carry on from where the last run stopped, if that was within the day.
    const old = await recall<{ key: string; cursor: string; slots: [string, StockFlow][] }>(KEEP);
    const [head, window] = await Promise.all([logsClient.getBlockNumber(), blocksFor(logsClient, 86_400)]);
    const from = old?.key === `${key}|${window / 48n}` && BigInt(old.cursor) > head - window && BigInt(old.cursor) <= head + 1n ? old : undefined;
    st = g.__flow = { key, cursor: from ? BigInt(from.cursor) : head - window, head, window, step: MAX_STEP, slots: new Map(from?.slots) };
  }
  const s = st;
  s.running ??= (async () => {
    const started = Date.now();
    s.head = await logsClient.getBlockNumber();
    const by = new Map(pools.map((p) => [lower(p.pool), p]));
    const chunks = Array.from({ length: Math.ceil(pools.length / 10) }, (_, i) => pools.slice(i * 10, i * 10 + 10).map((p) => p.pool));
    const slotBlocks = Number(s.window / 48n);
    while (s.cursor <= s.head && Date.now() - started < BUDGET_MS) {
      const to = s.cursor + s.step - 1n > s.head ? s.head : s.cursor + s.step - 1n;
      try {
        const logs = (await Promise.all(chunks.map((address) => logsClient.getLogs({ address, event: SWAP, fromBlock: s.cursor, toBlock: to })))).flat();
        addSwaps(
          s.slots,
          logs.flatMap((l) => {
            const p = by.get(lower(l.address));
            if (!p || !l.transactionHash || l.args.amount0 === undefined || l.args.amount1 === undefined) return [];
            const usdc = BigInt(USDC_BASE) < BigInt(p.token) ? l.args.amount0 : l.args.amount1;
            return [{ symbol: p.symbol, tx: l.transactionHash, slot: Math.floor(Number(l.blockNumber) / slotBlocks), usd: Number(usdc) / 1e6 }];
          }),
        );
        s.cursor = to + 1n;
        if (s.step < MAX_STEP) s.step *= 2n;
      } catch (e) {
        if (s.step <= MIN_STEP) throw e;
        s.step /= 2n;
      }
    }
    const oldest = Math.floor(Number(s.head - s.window) / slotBlocks);
    for (const k of s.slots.keys()) if (Number(k.split("|")[0]) < oldest) s.slots.delete(k);
    // Every 5 minutes is enough: a restart reads the few blocks after it again.
    if (s.cursor > s.head && Date.now() - (s.saved ?? 0) > 300_000) {
      s.saved = Date.now();
      await remember(KEEP, { key: `${s.key}|${s.window / 48n}`, cursor: String(s.cursor), slots: [...s.slots] }, 86_400);
    }
  })().finally(() => (s.running = undefined));
  await s.running;
}

/** One stock's last `hours` (up to 24). Undefined until the whole day has been read. */
export function stockFlow(symbol: string, hours = 24): StockFlow | undefined {
  const s = g.__flow;
  if (!s || s.cursor <= s.head - s.window / 288n) return undefined;
  const out = none();
  const first = Math.floor(Number(s.head) / Number(s.window / 48n)) - hours * 2;
  for (const [k, f] of s.slots) if (k.endsWith(`|${symbol}`) && Number(k.split("|")[0]) >= first) for (const n of Object.keys(out) as (keyof StockFlow)[]) out[n] += f[n];
  return out.trades ? out : undefined;
}
