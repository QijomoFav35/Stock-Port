/** /insights: why stocks are moving, what past days suggest, and what is about to matter. Readable without a wallet. */
import { Suspense } from "react";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import MarketRead from "@/components/MarketRead";
import { MORE_KINDS } from "@/lib/readCards";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Market insights · Stock Port",
  description: "Why tokenized stocks are moving today, with the filings, headlines and Base trades behind each answer, and what past days suggest comes next.",
};

export default function InsightsPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          label="Insights"
          help=""
          title={
            <>
              Why stocks <em>are moving.</em>
            </>
          }
          sub="Causes come from news, SEC filings and every trade in the Base pools. Hints come from past closing prices."
        />
        <div style={{ marginBottom: 20 }}>
          <MarketClock guardLink={false} />
        </div>
        <Suspense fallback={<div className="card skel" style={{ height: 260 }} />}>
          <MarketRead kinds={MORE_KINDS} />
        </Suspense>
      </section>
    </main>
  );
}
