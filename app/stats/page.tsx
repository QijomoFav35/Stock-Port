import GateHead from "@/components/GateHead";
import UsageBoard from "@/components/UsageBoard";
import GuardLog from "@/components/GuardLog";
import { getTr } from "@/lib/i18nServer";

export const metadata = {
  title: "Onchain stats · Stock Port",
  description: "Every Stock Port tx on Base, found onchain by its Builder Code. Live counts of baskets, loans and Loan Guard top-ups.",
};

export default async function StatsPage() {
  const tr = await getTr();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="LOG"
          label="Onchain stats"
          title={
            tr("Onchain stats.")
          }
          sub="Every Stock Port transaction on Base."
        />
        <div className="card pad">
          <UsageBoard />
        </div>
        <GuardLog titled />
      </section>
    </main>
  );
}
