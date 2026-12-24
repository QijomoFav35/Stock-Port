import { headers } from "next/headers";
import AutoPilotDesk from "@/components/AutoPilotDesk";
import GateHead from "@/components/GateHead";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { loadStockData } from "@/lib/stockData";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "AutoPilot · Stock Port",
  description: "Set rules for rotating between stock baskets, then approve each move or let AutoPilot trade inside your limits.",
};

export default async function AutoPilotPage() {
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  const { stocks } = await loadStockData({ withPeg: false });
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="B2"
          label="AutoPilot"
          title={
            <>
              Rotate <em>by your rules.</em>
            </>
          }
          sub="Set the rules. Approve each move, or let AutoPilot trade inside them."
        />
        <AutoPilotDesk stocks={stocks} geoBlocked={geoBlocked} />
      </section>
    </main>
  );
}
