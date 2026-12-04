import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import BorrowCard from "@/components/BorrowCard";
import GuardCard from "@/components/GuardCard";
import GuardAgent from "@/components/GuardAgent";
import GateHead from "@/components/GateHead";
import BankrCard from "@/components/BankrCard";
import MarketClock from "@/components/MarketClock";
import { STOCK_RESERVES } from "@/lib/aave";
import { getT } from "@/lib/i18nServer";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Borrow · Stock Port",
  description: "Borrow USDC against your tokenized stocks on Aave V4, with Loan Guard repaying before liquidation. Self-custody.",
};

export default async function BorrowPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[] }> }) {
  const raw = (await searchParams).stock;
  const want = Array.isArray(raw) ? raw[0] : raw;
  const initial = STOCK_RESERVES.find((r) => r.symbol.toLowerCase() === want?.toLowerCase())?.symbol;
  const t = await getT();
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  return (
    <main className="glowbg">
      <section className="wrap sec-page">
        <GateHead
          page
          gate="A1"
          label={t("borrow.label")}
          title={
            <>
              {t("borrow.title1")} <em>{t("borrow.title2")}</em>
            </>
          }
          sub={t("borrow.sub")}
        />
        <div className="sec-narrow" style={{ marginBottom: 16 }}>
          <MarketClock />
        </div>
        <div className="sec-narrow">
          <BorrowCard geoBlocked={geoBlocked} initial={initial} />
        </div>
        {!geoBlocked && (
          <div id="x" className="sec-narrow" style={{ marginTop: 24 }}>
            <BankrCard site={SITE} />
          </div>
        )}
      </section>

      <section id="guard" className="wrap sec" style={{ paddingBottom: 64 }}>
        <GateHead
          gate="A2"
          label="Loan Guard"
          title={
            <>
              An agent that <em>watches your loan.</em>
            </>
          }
          sub="Stocks can dump while you sleep, and NAV goes stale when TradFi closes for the weekend. The Guard Agent reads live pool prices to warn you before the Monday open, and Loan Guard repays from your own USDC reserve, with a stricter trigger over the weekend, before Aave can liquidate you."
        />
        <div className="sec-narrow">
          <GuardCard />
        </div>
        <div style={{ marginTop: 24 }}>
          <GuardAgent />
        </div>
      </section>
    </main>
  );
}
