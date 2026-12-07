/**
 * Base block times, read from the chain instead of assumed. Base went from one block every 2 seconds to one every
 * 0.2 seconds, so "blocks × 2s" turned 35 hours into 15 days. Ages use each block's real timestamp; block windows
 * use the measured rate, re-measured every hour.
 */
/** Any client that can read blocks (the stats client, the public client). */
type Reader = { getBlock(a: { blockNumber: bigint }): Promise<{ timestamp: bigint }>; getBlockNumber(): Promise<bigint> };

const tsCache = new Map<number, number>();
let rate: { at: number; secPerBlock: number } | undefined;

/** Unix seconds of a block, cached forever (a block's time never changes). */
export async function blockTs(client: Pick<Reader, "getBlock">, block: number): Promise<number | undefined> {
  const hit = tsCache.get(block);
  if (hit) return hit;
  const b = await client.getBlock({ blockNumber: BigInt(block) }).catch(() => undefined);
  if (!b) return undefined;
  const ts = Number(b.timestamp);
  tsCache.set(block, ts);
  if (tsCache.size > 5000) tsCache.delete(tsCache.keys().next().value!);
  return ts;
}

/** Seconds per block over the last ~20,000 blocks. Falls back to 0.2s (Base today) if the chain can't be read. */
export async function secPerBlock(client: Reader): Promise<number> {
  if (rate && Date.now() - rate.at < 3_600_000) return rate.secPerBlock;
  try {
    const head = await client.getBlockNumber();
    const [a, b] = await Promise.all([client.getBlock({ blockNumber: head }), client.getBlock({ blockNumber: head - 20_000n })]);
    const s = Number(a.timestamp - b.timestamp) / 20_000;
    if (s > 0) rate = { at: Date.now(), secPerBlock: s };
  } catch {}
  return rate?.secPerBlock ?? 0.2;
}

/** How many blocks cover `seconds` at today's rate. */
export async function blocksFor(client: Reader, seconds: number): Promise<bigint> {
  return BigInt(Math.ceil(seconds / (await secPerBlock(client))));
}
