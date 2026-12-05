import GateHead from "@/components/GateHead";
import MyLoan from "@/components/MyLoan";
import DashTabs from "@/components/DashTabs";

export const metadata = {
  title: "Dashboard · Stock Port",
  description: "Manage your positions on Base: what you borrowed, health, liquidation price, collateral and Loan Guard.",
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
              Manage <em>your positions.</em>
            </>
          }
          sub="Your loans and what protects them."
        />
        <DashTabs on="/dashboard" />
        <MyLoan />
      </section>
    </main>
  );
}
