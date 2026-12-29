/** /protect: everything that watches a loan. Loan Guard, Weekend Stop and the Guard Agent's live log. */
import { Suspense } from "react";
import GateHead from "@/components/GateHead";
import GuardAgent from "@/components/GuardAgent";
import GuardCard from "@/components/GuardCard";
import LendTabs from "@/components/LendTabs";
import MarketRead from "@/components/MarketRead";
import { LOAN_KINDS } from "@/lib/readCards";
import WeekendStopCard from "@/components/WeekendStopCard";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Loan Guard · Stock Port",
  description: "Loan Guard repays part of your loan before liquidation, from your own USDC reserve. Weekend Stop acts before US markets close.",
};

export default async function ProtectPage() {
  const tr = await getTr();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<LendTabs on="/protect" />}
          label="Loan Guard"
          title={
            <>{tr("Loan Guard repays part of a loan")}{" "}<em>{tr("before liquidation.")}</em>
            </>
          }
          sub="From your own USDC reserve. A higher trigger applies on weekends."
        />
        <div className="sec-narrow" style={{ display: "grid", gap: 16 }}>
          <div id="guard">
            <GuardCard />
          </div>
          <Suspense>
            <MarketRead kinds={LOAN_KINDS} quiet />
          </Suspense>
          <div id="weekend">
            <WeekendStopCard />
          </div>
          <div id="watch">
            <GuardAgent />
          </div>
        </div>
      </section>
    </main>
  );
}
