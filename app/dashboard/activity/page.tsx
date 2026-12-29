import GateHead from "@/components/GateHead";
import MyActivity from "@/components/MyActivity";
import DashTabs from "@/components/DashTabs";
import { getTr } from "@/lib/i18nServer";

export const metadata = {
  title: "My activity · Stock Port",
  description: "Your own Stock Port txs on Base: buys, switches, loans and Loan Guard actions, each verifiable on Basescan.",
};

export default async function ActivityPage() {
  const tr = await getTr();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          tabs={<DashTabs on="/dashboard/activity" />}
          gate="A3"
          label="Dashboard"
          title={
            tr("Your activity.")
          }
          sub="Every Stock Port tx your wallet made on Base, found by our Builder Code. Nothing self-reported."
        />
        <MyActivity />
      </section>
    </main>
  );
}
