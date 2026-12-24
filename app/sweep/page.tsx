import { headers } from "next/headers";
import GateHead from "@/components/GateHead";
import SweepDesk from "@/components/SweepDesk";
import { getBasket } from "@/lib/baskets";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Sweep · Stock Port",
  description: "Turn small leftover token balances on Base into a basket of tokenized stocks.",
};

export default async function SweepPage({ searchParams }: { searchParams: Promise<{ basket?: string | string[] }> }) {
  const want = (await searchParams).basket;
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="B2"
          label="Sweep"
          title={
            <>
              Leftovers <em>into stocks.</em>
            </>
          }
          sub="Turn small token balances into a stock basket."
        />
        <SweepDesk geoBlocked={geoBlocked} initialId={getBasket(typeof want === "string" ? want : undefined).id} />
      </section>
    </main>
  );
}
