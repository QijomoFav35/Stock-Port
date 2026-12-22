/** Explorer links, on their own so read-only pages don't load the trade checks in lib/txGuard.ts. */
export const basescanAddress = (a: string) => `https://basescan.org/address/${a}`;
export const basescanTx = (h: string) => `https://basescan.org/tx/${h}`;
