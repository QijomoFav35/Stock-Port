import GateHead from "@/components/GateHead";
import DashTabs from "@/components/DashTabs";
import DashboardView from "@/components/DashboardView";
import { loadStockData } from "@/lib/stockData";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Portfolio · Stock Port",
  description: "Your portfolio on Base: stocks in your wallet, USDC, parked funds, loans and Loan Guard, with a way out for each.",
};

export default async function DashboardPage() {
  const tr = await getTr();
  const { stocks, error } = await loadStockData({ withPeg: false });
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          tabs={<DashTabs on="/dashboard" />}
          gate="A3"
          label="Dashboard"
          title={
            tr("Your positions.")
          }
          sub="What you hold, where your money sits, and how to take it out."
        />
        <DashboardView stocks={stocks} pricesDown={Boolean(error)} />
      </section>
    </main>
  );
}
