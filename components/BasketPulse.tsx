"use client";
/** The honest numbers for the picked basket (past return, earn now, borrow cost) and a short read. */
import { useEffect, useState } from "react";
import type { BasketPulse as Pulse } from "@/lib/basketPulse";

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

let shared: Promise<Pulse[] | undefined> | undefined;
const load = () =>
  (shared ??= fetch("/api/basket-pulse")
    .then((r) => r.json())
    .then((j) => (j.ok ? (j.baskets as Pulse[]) : undefined))
    .catch(() => undefined));

export default function BasketPulse({ id }: { id: string }) {
  const [all, setAll] = useState<Pulse[] | null>(null);
  useEffect(() => {
    let dead = false;
    load().then((b) => !dead && setAll(b ?? []));
    return () => {
      dead = true;
    };
  }, []);
  const p = all?.find((b) => b.id === id);
  if (all === null) return <div className="card muted" style={{ padding: 20, fontSize: 14 }}>Loading basket numbers…</div>;
  if (!p) return null;

  const tile = (label: string, value: string, note: string, tone?: "up" | "down") => (
    <div style={{ flex: "1 1 150px", minWidth: 0 }}>
      <div className="muted" style={{ fontSize: 13 }}>
        {label}
      </div>
      <div className="num" style={{ fontSize: 26, color: tone === "up" ? "var(--green, #66C800)" : tone === "down" ? "var(--red, #FC401F)" : undefined }}>
        {value}
      </div>
      <div className="muted" style={{ fontSize: 12 }}>
        {note}
      </div>
    </div>
  );

  return (
    <div className="card" style={{ padding: 20 }}>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
        {tile("Past 7 days", pct(p.d7), `30 days: ${pct(p.d30)} · price move, not yield`, p.d7 >= 0 ? "up" : "down")}
        {p.earnShare > 0
          ? tile(
              "Earn on Aave now",
              `${((p.earnApy / p.earnShare) * 100).toFixed(1)}% a year`,
              `in USDC on ${Math.round(p.earnShare * 100)}% of this basket${p.earnEnds ? `, current round ends ${day(p.earnEnds)}` : ""}`,
            )
          : tile("Earn on Aave now", "None", "Aave doesn't reward these stocks yet")}
        {p.borrowNet !== undefined && tile("Borrow USDC", `${(p.borrowNet * 100).toFixed(1)}% a year`, `after Aave rewards (rate before: ${((p.borrowApy ?? 0) * 100).toFixed(1)}%)`)}
      </div>

      <div style={{ marginTop: 18, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
        <div style={{ fontWeight: 600, fontSize: 15 }}>Basket read</div>
        <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14, lineHeight: 1.55 }}>
          {p.read.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", marginTop: 12, fontSize: 14 }}>
          <div className="soft" style={{ padding: 12, borderRadius: 12 }}>
            <strong>Bull case.</strong> {p.bull}
          </div>
          <div className="soft" style={{ padding: 12, borderRadius: 12 }}>
            <strong>Bear case.</strong> {p.bear}
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
          Built from live onchain reference prices and Aave&apos;s own rates. Past returns don&apos;t predict future ones, and Aave sets and can end its
          rewards. Not financial advice.
        </p>
      </div>
    </div>
  );
}
