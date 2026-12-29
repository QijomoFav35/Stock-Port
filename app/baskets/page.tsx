import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { getBasket } from "@/lib/baskets";
import { loadStockData } from "@/lib/stockData";
import BasketDesk from "@/components/BasketDesk";
import GateHead from "@/components/GateHead";
import TradeTabs, { TradeTitle } from "@/components/TradeTabs";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Trade · Stock Port",
  description: "Buy a themed basket of tokenized stocks from $1 in USDC, or rotate between baskets in one tx. Self-custody.",
};

export default async function BasketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tr = await getTr();
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  const sp = await searchParams;
  const initial = getBasket(typeof sp.basket === "string" ? sp.basket : undefined);
  // These two have pages of their own now. Old links keep working.
  if (sp.mode === "autopilot") redirect(sp.pilot === "auto" ? "/autopilot?pilot=auto" : "/autopilot");
  if (sp.mode === "sweep") redirect(`/sweep?basket=${initial.id}`);
  const { stocks, pegBy, error } = await loadStockData();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<TradeTabs />}
          gate="B1 · B2"
          label="Buy and rotate"
          title={
            <TradeTitle />
          }
          sub="Buy a themed tokenized stock basket from $1 in USDC or rotate themes in one transaction."
        />
        {error && <p className="err" role="alert">{tr("Prices are unavailable right now. Try again in a minute.")}</p>}
        <BasketDesk
          initialId={initial.id}
          stocks={stocks}
          peg={pegBy}
          geoBlocked={geoBlocked}
        />
        <p className="next-links">
          <Link href="/insights">{tr("Market catalysts")}</Link>
          <Link href="/risks">{tr("How we limit risk")}</Link>
        </p>
      </section>

    </main>
  );
}
