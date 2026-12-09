import GateHead from "@/components/GateHead";
import MyLoan from "@/components/MyLoan";
import DashTabs from "@/components/DashTabs";
import Portfolio from "@/components/Portfolio";
import { loadStockData } from "@/lib/stockData";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboard · Stock Port",
  description: "Your portfolio on Base: stocks in your wallet, USDC, parked funds, loans and Loan Guard, with a way out for each.",
};

export default async function DashboardPage() {
  const { stocks, error } = await loadStockData({ withPeg: false });
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="A3"
          label="Dashboard"
          title={
            <>
              Manage <em>your positions.</em>
            </>
          }
          sub="What you hold, where your money sits, and how to take it out."
        />
        <DashTabs on="/dashboard" />
        <Portfolio stocks={stocks} pricesDown={Boolean(error)} />
        <MyLoan />
      </section>
    </main>
  );
}
