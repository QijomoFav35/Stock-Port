/** Shared display helpers. */

/** "$1,234.50": dollars with two decimals. */
export const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "+0.3%", "-1.25%" or "0.0%": rounded first, so a value that rounds to zero never shows "-0.0%". */
export const signedPct = (v: number, digits: number) => {
  const r = Number(v.toFixed(digits));
  return `${r > 0 ? "+" : ""}${(r === 0 ? 0 : r).toFixed(digits)}%`;
};

/** "0x1234…abcd": a shortened address for display. */
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Cut to two decimals, never rounded up: a limit must not promise a cent too much, and 1.299 must not read as 1.30. */
export const floor2 = (n: number) => Math.floor(n * 100) / 100;
