import GateHead from "@/components/GateHead";
import UsageBoard from "@/components/UsageBoard";
import GuardLog from "@/components/GuardLog";

export const metadata = {
  title: "Onchain stats · Stock Port",
  description: "Every Stock Port tx on Base, found onchain by its Builder Code. Live counts of baskets, loans and Loan Guard top-ups.",
};

export default function StatsPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="LOG"
          label="Onchain stats"
          title={
            <>
              Onchain <em>stats.</em>
            </>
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
