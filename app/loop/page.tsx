import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import BorrowCard from "@/components/BorrowCard";
import LendTabs from "@/components/LendTabs";
import Link from "next/link";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { LOOP_RESERVES } from "@/lib/stockLoop";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Loop · Stock Port",
  description: "Go long on a tokenized stock on Base with borrowed USDC. Self-custody.",
};

export default async function LoopPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const tr = await getTr();
  const raw = (await searchParams).stock;
  const want = Array.isArray(raw) ? raw[0] : raw;
  const initial = LOOP_RESERVES.find((r) => r.symbol.toLowerCase() === want?.toLowerCase())?.symbol;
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
            <>{tr("$10 in,")}{" "}<em>{tr("$15 of stock.")}</em>
            </>
          }
          sub="Pick a stock, pick a size. Close anytime."
        />
        <div id="loop" className="sec-card">
          <BorrowCard geoBlocked={geoBlocked} initial={initial} mode="lev" />
        </div>
        <div className="sec-card" style={{ marginTop: 16 }}>
          <MarketClock />
        </div>
        <p className="next-links sec-card">
          <Link href="/protect#weekend">{tr("Close it before the weekend with Weekend Stop")}</Link>
        </p>
      </section>
    </main>
  );
}
