/**
 * Runs once when the server starts. Keeps the Market read warm in the background so visitors read it from memory:
 * - rebuilds the cards every 30 seconds (prices, Aave, Fear & Greed, the 24 hour onchain scans),
 * - the onchain scans only read new blocks each pass, about 15 Base blocks every 30 seconds.
 * - the finished cards are saved (Upstash) and loaded again here, before the server answers its first visitor.
 * - writes the bull and bear case of each stock about once a day (lib/thesis.ts).
 * No paid service. Set MARKET_READ_WARM=off to turn it off.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Onchain stats: catch up to the chain head in the background, so /stats is never stuck "catching up".
  const { startUsageLoop } = await import("@/lib/usage");
  startUsageLoop();
  // Pool vs reference price history, every 5 minutes (needs Upstash).
  const { startGapRecorder } = await import("@/lib/gapHistory");
  startGapRecorder();
  // Every stock's perps chart, so nobody waits for the first one.
  const { warmCharts } = await import("@/lib/perpMarkets");
  const charts = () => void warmCharts().catch(() => undefined);
  setTimeout(charts, 4_000);
  setInterval(charts, 5 * 60_000).unref?.();
  if (process.env.MARKET_READ_WARM === "off") return;
  // The numbers pages show, so no visitor waits for them. Right after a start, each page is opened once too.
  const { warmPageData, openPagesOnce } = await import("@/lib/warmPages");
  if (!(globalThis as { __pagesWarm?: boolean }).__pagesWarm) {
    (globalThis as { __pagesWarm?: boolean }).__pagesWarm = true;
    setTimeout(() => void warmPageData().then(openPagesOnce), 1_500);
    setInterval(() => void warmPageData(), 4 * 60_000).unref?.();
  }
  const g = globalThis as unknown as { __readWarm?: boolean };
  if (g.__readWarm) return;
  g.__readWarm = true;
  const { warmMarketRead, loadSavedRead } = await import("@/lib/marketRead");
  const { warmTheses, loadTheses } = await import("@/lib/thesis");
  const { warmDiscover, loadDiscover } = await import("@/lib/discover");
  const { warmIdeas } = await import("@/lib/liveIdeas");
  await Promise.all([loadSavedRead(), loadTheses(), loadDiscover()]);
  const tick = () => {
    void warmMarketRead().catch(() => undefined);
    void warmDiscover()
      .catch(() => undefined)
      .then(() => warmIdeas())
      .catch(() => undefined);
  };
  setTimeout(tick, 3_000); // let the server finish booting first
  setInterval(tick, 30_000).unref?.();
  // Bull and bear cases, one stock at a time. The insights go first after a start.
  const cases = () => void warmTheses().catch((e) => console.warn("[insights] thesis", (e as Error).message));
  setTimeout(() => {
    cases();
    setInterval(cases, 30_000).unref?.();
  }, 150_000).unref?.();
}
