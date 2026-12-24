import { headers } from "next/headers";
import GateHead from "@/components/GateHead";
import DashTabs from "@/components/DashTabs";
import BridgeCard from "@/components/BridgeCard";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Bridge to Base · Stock Port",
  description: "Bring USDC, USDT or ETH from Ethereum, Arbitrum, Optimism, Polygon, BNB Chain or Avalanche to Base, without leaving Stock Port.",
};

export default async function BridgePage() {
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
              Bridge <em>to Base.</em>
            </>
          }
          sub="Bring funds from another network and start buying stocks."
        />
        <DashTabs on="/dashboard/bridge" />
        <BridgeCard geoBlocked={geoBlocked} />
      </section>
    </main>
  );
}
