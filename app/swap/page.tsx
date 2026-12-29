import { headers } from "next/headers";
import GateHead from "@/components/GateHead";
import TradeTabs from "@/components/TradeTabs";
import SwapCard from "@/components/SwapCard";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Swap and bridge · Stock Port",
  description: "Swap tokens and bridge them to Base from Ethereum, Arbitrum, BNB Chain and over 30 more networks, without leaving Stock Port.",
};

export default async function SwapPage() {
  const tr = await getTr();
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<TradeTabs />}
          gate="A4"
          label="Trade"
          title={
            tr("Swap and bridge.")
          }
          sub="Trade tokens and move them between networks in one place."
        />
        <div id="trade" className="sec-card">
          <SwapCard geoBlocked={geoBlocked} />
        </div>
      </section>
    </main>
  );
}
