import { headers } from "next/headers";
import AutoPilotDesk from "@/components/AutoPilotDesk";
import GateHead from "@/components/GateHead";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { loadStockData } from "@/lib/stockData";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "AutoPilot · Stock Port",
  description: "Set rules for rotating between stock baskets, then approve each move or let AutoPilot trade inside your limits.",
};

export default async function AutoPilotPage() {
  const tr = await getTr();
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
            tr("AutoPilot rotates by your rules.")
          }
        />
        <AutoPilotDesk stocks={stocks} geoBlocked={geoBlocked} />
      </section>
    </main>
  );
}
