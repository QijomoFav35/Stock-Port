import Link from "next/link";
import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { BASKETS, getBasket } from "@/lib/baskets";
import { loadStockData } from "@/lib/stockData";
import BasketDesk from "@/components/BasketDesk";
import GateHead from "@/components/GateHead";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Trade · Stock Port",
  description: "Buy a themed basket of tokenized stocks from $1 in USDC, or rotate between baskets in one tx. Self-custody.",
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
              {BASKETS.length} baskets
              <br />
              <em>Rotate anytime.</em>
            </>
          }
          sub="Buy a themed tokenized stock basket from $1 in USDC or rotate themes in one transaction."
        />
        {error && <p className="err" role="alert">Prices are unavailable right now. Try again in a minute.</p>}
        <BasketDesk
          key={`${initial.id}-${typeof sp.mode === "string" ? sp.mode : ""}-${typeof sp.from === "string" ? sp.from : ""}-${typeof sp.symbol === "string" ? sp.symbol : ""}`}
          baskets={BASKETS}
          initialId={initial.id}
          stocks={stocks}
          peg={pegBy}
          geoBlocked={geoBlocked}
        />
        <p className="next-links">
          <Link href="/insights">Why stocks are moving</Link>
          <Link href="/risks">How we limit risk</Link>
        </p>
      </section>

    </main>
  );
}
