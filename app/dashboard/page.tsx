import GateHead from "@/components/GateHead";
import MyLoan from "@/components/MyLoan";
import DashTabs from "@/components/DashTabs";

export const metadata = {
  title: "Dashboard · Stock Port",
  description: "Your positions on Base in one place: what you borrowed on Aave V4, health, liquidation price, collateral and Loan Guard.",
};

export default function DashboardPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="A3"
          label="Dashboard"
          title={
            <>
              Your positions, <em>at a glance.</em>
            </>
          }
          sub="What you borrowed, your health factor, your liquidation price, your collateral and whether Loan Guard is on. Read straight from Aave on Base."
        />
        <DashTabs on="/dashboard" />
        <MyLoan />
      </section>
    </main>
  );
}
