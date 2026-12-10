"use client";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import PortCard from "@/components/PortCard";
import RotateCard from "@/components/RotateCard";
import AutoPilotCard from "@/components/AutoPilotCard";
import SweepCard from "@/components/SweepCard";
import SellCard from "@/components/SellCard";
import PegChip from "@/components/PegChip";
import BasketPulse from "@/components/BasketPulse";
import type { Basket } from "@/lib/baskets";
import type { PegHealth } from "@/lib/peg";
import { usd } from "@/lib/format";
import { stockIcon } from "@/lib/stockIcons";

export type StockInfo = { symbol: string; name: string; icon?: string; nav?: number; address?: string; decimals?: number };

const LEG_COLORS = ["#0000FF", "#3C8AFF", "#FFD12F", "#66C800", "#B6F569", "#FC401F"];

/** Stock logo, stored in this site (public/stock-icons). If it can't load, a colored badge with the ticker. */
function Logo({ s, size = 40, color = "#0000FF" }: { s?: StockInfo; size?: number; color?: string }) {
  const [broken, setBroken] = useState(false);
  const ticker = (s?.symbol ?? "?").replace(/c$/, "");
  // Our own logo file by symbol, so it shows even before the price data arrives.
  const icon = s?.icon ?? (s?.symbol ? stockIcon(s.symbol) : undefined);
  const light = color === "#FFD12F" || color === "#B6F569";
  return (
    <span className="logo" style={{ width: size, height: size, flex: "none", background: icon && !broken ? "#fff" : color, border: "1px solid var(--line)" }}>
      {icon && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={icon} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <span className="num" style={{ fontSize: size * (ticker.length > 3 ? 0.26 : 0.32), fontWeight: 700, color: light ? "#0A0B0D" : "#fff" }}>
          {ticker.slice(0, 4)}
        </span>
      )}
    </span>
  );
}

/** Pick a themed basket, see what's in it (with peg health), and buy it. */
export default function BasketDesk({
  baskets,
  initialId,
  stocks,
  peg,
  geoBlocked,
  side,
}: {
  side?: ReactNode;
  baskets: Basket[];
  initialId: string;
  stocks: Record<string, StockInfo>;
  peg: Record<string, PegHealth>;
  geoBlocked: boolean;
}) {
  const [id, setId] = useState(initialId);
  // Basket pills scroll sideways on phones: fade the right edge while more pills are hidden, and nudge once on first view.
  const chipsRef = useRef<HTMLDivElement>(null);
  const [moreChips, setMoreChips] = useState(false);
  const checkChips = useCallback(() => {
    const el = chipsRef.current;
    if (el) setMoreChips(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    checkChips();
    // Re-check once fonts and layout settle, so the right-edge fade shows when a basket is off screen.
    document.fonts?.ready.then(checkChips).catch(() => undefined);
    const late = window.setTimeout(checkChips, 600);
    window.addEventListener("resize", checkChips);
    let seen = false;
    try {
      seen = sessionStorage.getItem("sp_chips_nudge") === "1";
      sessionStorage.setItem("sp_chips_nudge", "1");
    } catch {}
    const timers: number[] = [];
    if (!seen && el.scrollWidth > el.clientWidth + 8 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      timers.push(window.setTimeout(() => el.scrollTo({ left: 72, behavior: "smooth" }), 700));
      timers.push(window.setTimeout(() => el.scrollTo({ left: 0, behavior: "smooth" }), 1400));
    }
    return () => {
      window.removeEventListener("resize", checkChips);
      window.clearTimeout(late);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [checkChips]);
  const [mode, setMode] = useState<"buy" | "sell" | "rotate" | "sweep" | "auto">("buy");
  const [rotateFrom, setRotateFrom] = useState<string>();
  const [sellSymbol, setSellSymbol] = useState<string>();
  // Routes link to /baskets?mode=rotate and /baskets?mode=autopilot.
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("mode");
    if (m === "rotate") setMode("rotate");
    const f = new URLSearchParams(window.location.search).get("from");
    if (m === "rotate" && f) setRotateFrom(f);
    if (m === "autopilot") setMode("auto");
    if (m === "sweep") setMode("sweep");
    if (m === "sell") {
      setMode("sell");
      const sym = new URLSearchParams(window.location.search).get("symbol");
      if (sym) setSellSymbol(sym);
    }
    // No basket in the link: open the one you looked at last time.
    if (!new URLSearchParams(window.location.search).get("basket")) {
      try {
        const last = localStorage.getItem("sp-last-basket");
        if (last && baskets.some((b) => b.id === last)) setId(last);
      } catch {}
    }
    // Links from the Market read cards end in #desk: bring the basket into view instead of the page top.
    if (window.location.hash === "#desk") {
      requestAnimationFrame(() => document.getElementById("desk")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const basket = baskets.find((b) => b.id === id) ?? baskets[0];
  const pick = (next: string) => {
    setId(next);
    try {
      localStorage.setItem("sp-last-basket", next);
    } catch {}
    // On phones the basket box sits below the picker: keep it in view.
    if (window.matchMedia("(max-width: 720px)").matches) {
      requestAnimationFrame(() => document.getElementById("desk")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("basket", next);
      window.history.replaceState(null, "", u);
    } catch {}
  };

  return (
    <div id="desk" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 24, scrollMarginTop: "var(--nav-h)" }}>
      {/* Two separate boxes side by side, same height: the basket (with its live numbers) and the trade box. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
          gap: 24,
          alignItems: "stretch",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 24, minWidth: 0 }}>
        <div className="card pad" style={{ flex: 1 }}>
          <div ref={chipsRef} onScroll={checkChips} role="tablist" aria-label="Baskets" className={`chiprow desk-chips${moreChips ? " more" : ""}`}>
            {baskets.map((b) => {
              const on = b.id === basket.id;
              return (
                <button
                  key={b.id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => pick(b.id)}
                  className="btn btn-sm"
                  style={{
                    background: on ? b.color : "#fff",
                    color: on ? b.ink : "var(--ink)",
                    border: on ? `1px solid ${b.color}` : "1px solid var(--line-hi)",
                    boxShadow: "none",
                  }}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={{ width: 14, height: 14, borderRadius: 7, background: basket.color, flex: "none" }} />
            <span className="muted" style={{ fontSize: 14 }}>{basket.legs.length} stocks</span>
          </div>
          <div className="disp" style={{ fontSize: "clamp(26px, 7vw, 34px)", marginTop: 10 }}>
            {basket.name}
          </div>
          <p className="muted" style={{ marginTop: 6, fontSize: 15 }}>
            {basket.thesis}
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14, marginTop: 20, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
            {basket.legs.map((l, i) => {
              const s = stocks[l.symbol];
              return (
                <div key={l.symbol} style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <Logo s={s ?? { symbol: l.symbol, name: l.symbol }} size={36} color={LEG_COLORS[i % LEG_COLORS.length]} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: 600 }}>
                      <span>{l.symbol}</span>
                      <span className="num">{s?.nav ? usd(s.nav) : "n/a"}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "4px 8px", fontSize: 13, color: "var(--g60)", alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: "1 1 140px" }}>
                        {(l.weightBps / 100).toFixed(l.weightBps % 100 ? 1 : 0)}% · {s?.name ?? ""}
                      </span>
                      <PegChip peg={peg[l.symbol]} compact />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <BasketPulse id={basket.id} />
        </div>
        {side}
        </div>

        <div className="card desk-trade">
          <div role="tablist" aria-label="Buy, sell or rotate" className="desk-tabs">
            {(["buy", "sell", "rotate", "sweep", "auto"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
              >
                {m === "buy" ? "Buy" : m === "sell" ? "Sell" : m === "rotate" ? "Rotate" : m === "sweep" ? "Sweep" : "AutoPilot"}
              </button>
            ))}
          </div>
          <div className="desk-body">
          {mode === "buy" ? (
            <PortCard key={basket.id} geoBlocked={geoBlocked} basket={{ id: basket.id, name: basket.name }} />
          ) : mode === "sell" ? (
            <SellCard key={basket.id} basket={basket} stocks={stocks} geoBlocked={geoBlocked} initialSymbol={sellSymbol} />
          ) : mode === "sweep" ? (
            <SweepCard key={basket.id} geoBlocked={geoBlocked} basket={{ id: basket.id, name: basket.name }} />
          ) : mode === "rotate" ? (
            <RotateCard key={basket.id + (rotateFrom ?? "")} baskets={baskets} to={basket} stocks={stocks} geoBlocked={geoBlocked} initialFrom={rotateFrom} />
          ) : (
            <AutoPilotCard
              baskets={baskets}
              stocks={stocks}
              geoBlocked={geoBlocked}
              onApprove={(from, to) => {
                pick(to);
                setRotateFrom(from || undefined);
                setMode(from ? "rotate" : "buy");
              }}
            />
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
