import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import BorrowCard from "@/components/BorrowCard";
import LendTabs from "@/components/LendTabs";
import Link from "next/link";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { STOCK_RESERVES } from "@/lib/aave";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Loop · Stock Port",
  description: "Go 1.5x or 2x long on a tokenized stock on Base. Self-custody.",
};

export default async function LoopPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const raw = (await searchParams).stock;
  const want = Array.isArray(raw) ? raw[0] : raw;
  const initial = STOCK_RESERVES.find((r) => r.symbol.toLowerCase() === want?.toLowerCase())?.symbol;
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<LendTabs on="/loop" />}
          gate="B2"
          label="Loop"
          title={
            <>
              $10 in, <em>$20 of stock.</em>
            </>
          }
          sub="Pick a stock, pick 1.5x or 2x. Close anytime."
        />
        <div id="loop" className="sec-narrow">
          <BorrowCard geoBlocked={geoBlocked} initial={initial} mode="lev" />
        </div>
        <div className="sec-narrow" style={{ marginTop: 16 }}>
          <MarketClock />
        </div>
        <p className="next-links sec-narrow">
          <Link href="/protect#weekend">Close it before the weekend with Weekend Stop</Link>
        </p>
      </section>
    </main>
  );
}
