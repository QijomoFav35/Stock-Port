import { headers } from "next/headers";
import GateHead from "@/components/GateHead";
import DashTabs from "@/components/DashTabs";
import SwapCard from "@/components/SwapCard";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Swap and add funds · Stock Port",
  description: "Swap ETH and USDC on Base, or add USDC with a card, an exchange or another wallet. Everything stays in your own wallet.",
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
              Swap and <em>add funds.</em>
            </>
          }
          sub="ETH to USDC, USDC to ETH, or new USDC from a card, an exchange or another wallet."
        />
        <DashTabs on="/dashboard/swap" />
        <SwapCard geoBlocked={geoBlocked} />
      </section>
    </main>
  );
}
