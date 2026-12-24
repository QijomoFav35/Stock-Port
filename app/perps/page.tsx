import { headers } from "next/headers";
import PerpsDesk from "@/components/PerpsDesk";
import TradeTabs from "@/components/TradeTabs";
import { GEO_HEADER, isPerpsBlocked } from "@/lib/geo";
import { getPerpMarkets } from "@/lib/perpMarkets";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Stock perps · Stock Port",
  description: "Go long or short on 18 stocks with leverage. Stock perpetuals on Base, with USDC.",
};

export default async function PerpsPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const raw = (await searchParams).stock;
  const want = (Array.isArray(raw) ? raw[0] : raw)?.toLowerCase();
  // The page never waits long for the exchange: after two seconds it opens and the prices follow.
  const first = await Promise.race([getPerpMarkets().catch(() => []), new Promise<never[]>((r) => setTimeout(() => r([]), 2_000))]);
  const geoBlocked = isPerpsBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg px-page">
      <section className="wrap" style={{ paddingTop: 16, paddingBottom: 64 }}>
        <TradeTabs />
        <h1 className="sr-only">Stock perps</h1>
        <PerpsDesk geoBlocked={geoBlocked} initial={first.find((m) => m.symbol.toLowerCase() === want)?.symbol} first={first} />
      </section>
    </main>
  );
}
