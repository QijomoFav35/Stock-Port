/** Adds up swaps per stock and half hour, for lib/poolFlow.ts. No network, so scripts/check-insights.mjs can test it. */
export const LARGE_USD = 10_000;
/** A whale trade. The cards, lib/terms.ts and the docs name this number too. */
export const WHALE_USD = 100_000;

export type StockFlow = { usd: number; buyUsd: number; sellUsd: number; trades: number; largeBuys: number; largeSells: number; largeBuyUsd: number; largeSellUsd: number; whaleBuys: number; whaleSells: number; whaleBuyUsd: number; whaleSellUsd: number };
export const none = (): StockFlow => ({ usd: 0, buyUsd: 0, sellUsd: 0, trades: 0, largeBuys: 0, largeSells: 0, largeBuyUsd: 0, largeSellUsd: 0, whaleBuys: 0, whaleSells: 0, whaleBuyUsd: 0, whaleSellUsd: 0 });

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
    if (size >= WHALE_USD) {
      f[usd > 0 ? "whaleBuys" : "whaleSells"]++;
      f[usd > 0 ? "whaleBuyUsd" : "whaleSellUsd"] += size;
    }
    slots.set(k, f);
  }
}
