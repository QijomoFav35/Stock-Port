/** Shared display helpers. */

/** "$1,234.50": dollars with two decimals. */
export const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "0x1234…abcd": a shortened address for display. */
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
