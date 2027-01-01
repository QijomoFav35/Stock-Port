/** How much of the money a swap or bridge costs: what goes in against what comes out, both in dollars. */
export const HIGH_IMPACT = 5;

/** In percent. Undefined when either side has no dollar price. Never below zero: a gain is not an impact. */
export function priceImpact(inUsd?: number, outUsd?: number): number | undefined {
  if (!(inUsd! > 0) || !(outUsd! >= 0)) return undefined;
  return Math.max(0, (1 - outUsd! / inUsd!) * 100);
}
/** The reference price can be a few minutes old, so tiny differences mean nothing. */
export const impactText = (pct: number | undefined) => (pct === undefined ? "Unavailable" : pct < 0.1 ? "<0.1%" : `${pct.toFixed(pct < 1 ? 2 : 1)}%`);
