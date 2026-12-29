/** The visitor's region, for wallet actions with no server route of ours behind them. Buys and swaps are checked there. */
export async function requireOpenRegion(what: string) {
  const geo = await fetch("/api/geo", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
    .then((r) => (r.ok ? (r.json() as Promise<{ tradingBlocked?: boolean }>) : undefined))
    .catch(() => undefined);
  if (typeof geo?.tradingBlocked !== "boolean") throw new Error("We couldn't check your region. Try again in a moment.");
  if (geo.tradingBlocked) throw new Error(`${what} isn't available in your region.`);
}
