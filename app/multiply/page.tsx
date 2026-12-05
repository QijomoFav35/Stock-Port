import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import BorrowCard from "@/components/BorrowCard";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { STOCK_RESERVES } from "@/lib/aave";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Multiply · Stock Port",
  description: "Multiply your exposure: go 1.5x or 2x long a tokenized stock on Base in one confirm, built on Aave V4 and Aerodrome, with Loan Guard on by default. Self-custody.",
};

export default async function MultiplyPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const raw = (await searchParams).stock;
  const want = Array.isArray(raw) ? raw[0] : raw;
  const initial = STOCK_RESERVES.find((r) => r.symbol.toLowerCase() === want?.toLowerCase())?.symbol;
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="B2"
          label="Multiply"
          title={
            <>
              More upside on <em>the stocks you like.</em>
            </>
          }
          sub="Pick a stock, pick 1.5x or 2x, confirm once. Your position sits on Aave in your own wallet, and you can close it anytime in one confirm."
        />
        <div className="sec-narrow" style={{ marginBottom: 16 }}>
          <MarketClock />
        </div>
        <div className="sec-narrow">
          <BorrowCard geoBlocked={geoBlocked} initial={initial} mode="lev" />
        </div>
      </section>
    </main>
  );
}
