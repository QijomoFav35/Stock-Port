"use client";
/** Three live numbers for the picked basket, shown inside the basket box: past 7 days, earn on Aave now, borrow USDC. */
import { useEffect, useState } from "react";
import type { BasketPulse as Pulse } from "@/lib/basketPulse";
import Term from "@/components/Term";

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

let shared: { at: number; p: Promise<Pulse[] | undefined> } | undefined;
/** One request shared by every basket tab, refreshed after 2 minutes. */
const load = () => {
  if (!shared || Date.now() - shared.at > 120_000) {
    const p = fetch("/api/basket-pulse")
      .then((r) => r.json())
      .then((j) => (j.ok ? (j.baskets as Pulse[]) : undefined))
      .catch(() => undefined);
    shared = { at: Date.now(), p };
  }
  return shared.p;
};

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "up" | "down" }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div className="muted" style={{ fontSize: 13 }}>
        <Term label={label} />
      </div>
      <div className="num" style={{ fontSize: "clamp(18px, 5vw, 24px)", lineHeight: 1.2, marginTop: 2, color: tone === "up" ? "#66C800" : tone === "down" ? "#FC401F" : undefined }}>
        {value}
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
        {note}
      </div>
    </div>
  );
}

export default function BasketPulse({ id }: { id: string }) {
  const [all, setAll] = useState<Pulse[] | null>(null);
  useEffect(() => {
    let dead = false;
    const pull = () => load().then((b) => !dead && setAll(b ?? []));
    pull();
    const t = setInterval(() => {
      if (!document.hidden) pull();
    }, 120_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, []);
  const p = all?.find((b) => b.id === id);

  return (
    <div style={{ marginTop: 20, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
      {all === null ? (
        <p className="muted" style={{ fontSize: 14, margin: 0 }}>
          Reading live numbers from Base and Aave…
        </p>
      ) : !p ? (
        <p className="muted" style={{ fontSize: 14, margin: 0 }}>
          Live numbers are unavailable right now. Try again in a minute.
        </p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            {p.covered > 0 ? (
              <Tile label="Past 7 days" value={pct(p.d7)} note={`30 days: ${pct(p.d30)}`} tone={p.d7 >= 0 ? "up" : "down"} />
            ) : (
              <Tile label="Past 7 days" value="…" note="Reading prices from Base" />
            )}
            {p.earnShare > 0 ? (
              <Tile
                label="Earn on Aave now"
                value={`${((p.earnApy / p.earnShare) * 100).toFixed(1)}%`}
                note={`a year in USDC${p.earnShare < 0.99 ? ` on ${Math.round(p.earnShare * 100)}%` : ""}${p.earnEnds ? `, ends ${day(p.earnEnds)}` : ""}`}
              />
            ) : (
              <Tile label="Earn on Aave now" value="None" note="Aave doesn't reward these yet" />
            )}
            {p.borrowNet !== undefined && (
              <Tile label="Borrow USDC" value={`${(p.borrowNet * 100).toFixed(1)}%`} note={`a year after Aave rewards (${((p.borrowApy ?? 0) * 100).toFixed(1)}% before)`} />
            )}
          </div>
          <p className="muted" style={{ fontSize: 11, margin: "12px 0 0" }}>
            Live from Chainlink prices on Base and Aave. Past returns don&apos;t predict future ones. Not financial advice.
          </p>
        </>
      )}
    </div>
  );
}
