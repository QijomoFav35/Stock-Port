/**
 * Runs once when the server starts. Keeps the Market read warm in the background so visitors read it from memory:
 * - rebuilds the cards every 30 seconds (prices, Aave, Fear & Greed, the 24 hour onchain scans),
 * - the onchain scans only read new blocks each pass, about 15 Base blocks every 30 seconds.
 * No database, no paid service, no extra key. Set MARKET_READ_WARM=off to turn it off.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Onchain stats: catch up to the chain head in the background, so /stats is never stuck "catching up".
  const { startUsageLoop } = await import("@/lib/usage");
  startUsageLoop();
  // Pool vs reference price history, every 5 minutes (needs Upstash).
  const { startGapRecorder } = await import("@/lib/gapHistory");
  startGapRecorder();
  if (process.env.MARKET_READ_WARM === "off") return;
  const g = globalThis as unknown as { __readWarm?: boolean };
  if (g.__readWarm) return;
  g.__readWarm = true;
  const { warmMarketRead } = await import("@/lib/marketRead");
  const tick = () => void warmMarketRead().catch(() => undefined);
  setTimeout(tick, 3_000); // let the server finish booting first
  setInterval(tick, 30_000).unref?.();
}
