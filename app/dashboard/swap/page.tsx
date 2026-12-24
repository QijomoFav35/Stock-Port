import { headers } from "next/headers";
import GateHead from "@/components/GateHead";
import DashTabs from "@/components/DashTabs";
import SwapCard from "@/components/SwapCard";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Swap and bridge · Stock Port",
  description: "Swap tokens and bridge them to Base from Ethereum, Arbitrum, BNB Chain and over 30 more networks, without leaving Stock Port.",
};

export default async function SwapPage() {
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 560 }}>
        <GateHead
          page
          gate="A4"
          label="Dashboard"
          title={
            <>
              Swap and <em>bridge.</em>
            </>
          }
          sub="Trade tokens and move them between networks in one place."
        />
        <DashTabs on="/dashboard/swap" />
        <SwapCard geoBlocked={geoBlocked} />
      </section>
    </main>
  );
}
