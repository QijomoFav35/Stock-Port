/** How much of a holding a sale takes. Its own file so scripts/check-money.mjs can test it. */

/** Share in basis points, with decimals, for `dollars` out of `held`. Undefined = more than is held, or nothing. */
export function shareFor(dollars: number, held: number): number | undefined {
  if (!(dollars > 0) || !(held > 0) || dollars > held + 0.005) return undefined;
  // Balances show cents, so the last half cent means "all of it" and no dust stays behind.
  return dollars >= held - 0.005 ? 10_000 : (dollars / held) * 10_000;
}

/** The raw amount for that share, cut down to a billionth of the balance. All of it is exactly all of it. */
export const shareOf = (balance: bigint, pctBps: number) => (pctBps >= 10_000 ? balance : (balance * BigInt(Math.round(pctBps * 1e5))) / 1_000_000_000n);
