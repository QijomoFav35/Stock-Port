/** Market read card on /baskets: this week's mood, the leading basket, a rotation idea and the weekend gap. Server component. */
import Link from "next/link";
import { getMarketRead } from "@/lib/marketRead";

const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

export default async function MarketRead() {
  const r = await getMarketRead().catch(() => undefined);
  if (!r) return null;
  const tone = r.mood === "Risk on" ? "var(--green, #66C800)" : r.mood === "Risk off" ? "var(--red, #FC401F)" : "var(--ink)";
  return (
    <section className="card" style={{ padding: 20, marginBottom: 24 }} aria-label="Market read">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 20 }}>Market read</h2>
        <span className="muted" style={{ fontSize: 13 }}>
          Updated {new Date(r.asOf).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC
        </span>
      </div>

      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 14 }}>
        <div style={{ flex: "1 1 140px" }}>
          <div className="muted" style={{ fontSize: 13 }}>Mood this week</div>
          <div className="num" style={{ fontSize: 26, color: tone }}>{r.mood}</div>
          <div className="muted" style={{ fontSize: 12 }}>
            {r.up} of {r.of} baskets up{r.fearGreed ? `, Fear & Greed ${r.fearGreed.value}` : ""}
          </div>
        </div>
        <div style={{ flex: "1 1 140px" }}>
          <div className="muted" style={{ fontSize: 13 }}>Leading basket</div>
          <div className="num" style={{ fontSize: 26 }}>{r.leader.name}</div>
          <div className="muted" style={{ fontSize: 12 }}>
            {pct(r.leader.d7)} in 7 days, {pct(r.leader.d30)} in 30
          </div>
        </div>
        <div style={{ flex: "1 1 140px" }}>
          <div className="muted" style={{ fontSize: 13 }}>{r.weekend.closed ? "Markets reopen" : "Weekend close"}</div>
          <div className="num" style={{ fontSize: 26 }}>in {r.weekend.hours}h</div>
          <div className="muted" style={{ fontSize: 12 }}>prices can gap at the Monday open</div>
        </div>
      </div>

      <ul style={{ margin: "16px 0 0", paddingLeft: 18, fontSize: 14, lineHeight: 1.55 }}>
        {r.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        {r.rotate && (
          <Link className="btn btn-blue" href={`/baskets?mode=rotate&basket=${r.rotate.to}&from=${r.rotate.from}`}>
            Rotate {r.rotate.fromName} to {r.rotate.toName}
          </Link>
        )}
        <Link className="btn btn-ghost" href="/loan">
          Check Loan Guard
        </Link>
      </div>

      <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        Built from onchain reference prices, Aave&apos;s rates and the public crypto Fear &amp; Greed index. A rule-based read, not a prediction. Past
        returns don&apos;t predict future ones. Not financial advice.
      </p>
    </section>
  );
}
