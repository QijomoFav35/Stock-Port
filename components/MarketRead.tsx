/** Market insights on /baskets: live signal cards (mood, hottest basket, rotation, weekend gap, Fear & Greed, earn). Server component. */
import { getMarketRead } from "@/lib/marketRead";
import ReadCards from "@/components/ReadCards";

export default async function MarketRead() {
  const r = await getMarketRead().catch(() => undefined);
  if (!r || !r.cards.length) return null;
  return (
    <section style={{ marginBottom: 28 }} aria-label="Market insights">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 22 }}>Market insights</h2>
      </div>
      <ReadCards cards={r.cards} />
    </section>
  );
}
