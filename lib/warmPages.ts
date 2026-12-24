/** Server only. Loads what the pages show before anyone asks, so no visitor is the one who waits. */
import { UNIVERSE } from "@/lib/baskets";
import { getAaveMarkets } from "@/lib/aaveMarkets";
import { getAaveYield } from "@/lib/aaveYield";
import { getBasketPulse } from "@/lib/basketPulse";
import { getCrewBoard } from "@/lib/crewBoard";
import { getPegHealth } from "@/lib/pegHealth";
import { getPerpMarkets } from "@/lib/perpMarkets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";

/** One after the other, to leave the server free for visitors. */
export async function warmPageData() {
  const steps: (() => Promise<unknown>)[] = [
    async () => getPegHealth((await listTokenizedStocks()).filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol))),
    getAaveMarkets,
    getAaveYield,
    getBasketPulse,
    getCrewBoard,
    getPerpMarkets,
  ];
  for (const s of steps) await s().catch(() => undefined);
}

/** After a start, the first visit to each page has to load its code. We make that visit ourselves. */
export async function openPagesOnce() {
  const port = process.env.PORT;
  if (!port || process.env.NODE_ENV !== "production") return;
  for (const p of ["/", "/markets", "/insights", "/perps", "/baskets", "/swap", "/borrow", "/earn", "/loop", "/protect", "/dashboard", "/stocks/nvdac", "/communities", "/stats", "/docs"]) {
    await fetch(`http://127.0.0.1:${port}${p}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) })
      .then((r) => r.text())
      .catch(() => undefined);
  }
}
