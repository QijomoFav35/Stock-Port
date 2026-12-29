import { headers } from "next/headers";
import PerpsDesk from "@/components/PerpsDesk";
import TradeTabs from "@/components/TradeTabs";
import { GEO_HEADER, isPerpsBlocked } from "@/lib/geo";
import { chartCandles, getPerpMarkets } from "@/lib/perpMarkets";
import { PERP_SYMBOLS } from "@/lib/perps";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Stock perps · Stock Port",
  description: "Go long or short on 18 stocks with leverage. Stock perpetuals on Base, with USDC.",
};

export default async function PerpsPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const tr = await getTr();
  const raw = (await searchParams).stock;
  const want = (Array.isArray(raw) ? raw[0] : raw)?.toLowerCase();
  // The page never waits long for the exchange: after two seconds it opens and the prices follow.
  const first = await Promise.race([getPerpMarkets().catch(() => []), new Promise<never[]>((r) => setTimeout(() => r([]), 2_000))]);
  const geoBlocked = isPerpsBlocked((await headers()).get(GEO_HEADER));
  // From our own list, not from the answer above: a slow exchange must not open another stock than the link names.
  const initial = PERP_SYMBOLS.find((s) => s.toLowerCase() === want);
  // Enough candles to draw the chart into the page. The rest follows.
  const candles = geoBlocked ? [] : await Promise.race([chartCandles(initial ?? "NVDAc", "60").catch(() => []), new Promise<never[]>((r) => setTimeout(() => r([]), 900))]);
  return (
    <main className="glowbg px-page">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <TradeTabs />
        <h1 className="sr-only">{tr("Stock perps")}</h1>
        <PerpsDesk geoBlocked={geoBlocked} initial={initial} first={first} candles={candles.slice(-180).map(({ time, open, high, low, close }) => ({ time, open, high, low, close }))} />
      </section>
    </main>
  );
}
