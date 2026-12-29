import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import BorrowCard from "@/components/BorrowCard";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { STOCK_RESERVES } from "@/lib/aave";
import { getT } from "@/lib/i18nServer";
import LendTabs from "@/components/LendTabs";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Borrow and earn USDC · Stock Port",
  description: "Earn on USDC by lending to stock borrowers, or borrow USDC against your tokenized stocks with Loan Guard on. Self-custody.",
};

export default async function BorrowPage({ searchParams }: { searchParams: Promise<{ stock?: string | string[]; tab?: string | string[] }> }) {
  const tr = await getTr();
  const sp = await searchParams;
  const raw = sp.stock;
  const earn = (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) === "earn";
  const want = Array.isArray(raw) ? raw[0] : raw;
  const initial = STOCK_RESERVES.find((r) => r.symbol.toLowerCase() === want?.toLowerCase())?.symbol;
  const t = await getT();
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  if (earn) redirect("/earn");
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<LendTabs on="/borrow" />}
          gate="A1"
          label={t("borrow.label")}
          title={
            <>
              {t("borrow.title1")} <em>{t("borrow.title2")}</em>
            </>
          }
          sub={t("borrow.sub")}
        />
        <div id="borrow" className="sec-card">
          <BorrowCard geoBlocked={geoBlocked} initial={initial} />
        </div>
        <div className="sec-card" style={{ marginTop: 16 }}>
          <MarketClock />
        </div>
        <p className="next-links sec-card">
          <Link href="/risks#flow">{tr("Who holds your assets")}</Link>
          <Link href="/agents#x">{tr("Borrow from X")}</Link>
        </p>
      </section>

    </main>
  );
}
