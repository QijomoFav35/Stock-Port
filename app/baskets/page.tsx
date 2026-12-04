import { miniAppMeta } from "@/lib/miniapp";
import { Suspense } from "react";
import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { BASKETS, getBasket } from "@/lib/baskets";
import { loadStockData } from "@/lib/stockData";
import BasketDesk from "@/components/BasketDesk";
import Guardrails from "@/components/Guardrails";
import GateHead from "@/components/GateHead";
import MarketRead from "@/components/MarketRead";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Baskets · Stock Port",
  description: "Buy a themed basket of tokenized stocks from $5 in USDC, or rotate between baskets in one tx. Self-custody.",
  other: miniAppMeta({ title: "Buy a basket from $5" }),
};

export default async function BasketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  const sp = await searchParams;
  const initial = getBasket(typeof sp.basket === "string" ? sp.basket : undefined);
  const { stocks, pegBy, error } = await loadStockData();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="B1 · B2"
          label="Buy and rotate"
          title={
            <>
              {BASKETS.length} baskets. <em>Rotate anytime.</em>
            </>
          }
          sub="Buy a themed basket from $5 in USDC, see what it returned and what Aave pays on it today, then switch themes in one tx."
        />
        {error && <p className="err" role="alert">Prices unavailable right now: {error}</p>}
        <BasketDesk
          key={`${initial.id}-${typeof sp.mode === "string" ? sp.mode : ""}-${typeof sp.from === "string" ? sp.from : ""}`}
          baskets={BASKETS}
          initialId={initial.id}
          stocks={stocks}
          peg={pegBy}
          geoBlocked={geoBlocked}
        />
        <div style={{ marginTop: 40 }}>
          <Suspense fallback={null}>
            <MarketRead />
          </Suspense>
        </div>
        <div style={{ marginTop: 24 }}>
          <Guardrails />
        </div>
      </section>

    </main>
  );
}
