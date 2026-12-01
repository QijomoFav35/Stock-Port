/** Market read on /baskets: live signal cards (mood, hottest basket, rotation, weekend gap, Fear & Greed, earn). Server component. */
import { getMarketRead } from "@/lib/marketRead";
import ReadCards from "@/components/ReadCards";

export default async function MarketRead() {
  const r = await getMarketRead().catch(() => undefined);
  if (!r || !r.cards.length) return null;
  return (
    <section style={{ marginBottom: 28 }} aria-label="Market read">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 22 }}>Market read</h2>
        <span className="muted" style={{ fontSize: 13 }}>
          These cards rewrite themselves as the market moves. Updated{" "}
          {new Date(r.asOf).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC
        </span>
      </div>
      <ReadCards cards={r.cards} />
      <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
        Built from live prices on Base, Aave and the crypto Fear &amp; Greed score. They show what already happened, not what will happen. Not financial advice.
      </p>
    </section>
  );
}
