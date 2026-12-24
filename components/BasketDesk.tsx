"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import PortCard from "@/components/PortCard";
import RotateCard from "@/components/RotateCard";
import SellCard from "@/components/SellCard";
import PegChip from "@/components/PegChip";
import BasketPulse from "@/components/BasketPulse";
import { tradeMode } from "@/components/TradeTabs";
import { BASKETS } from "@/lib/baskets";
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

const known = (id: string | null | undefined) => (id && BASKETS.some((b) => b.id === id) ? id : undefined);

/** Pick a themed basket, see what's in it (with peg health), and buy, sell or rotate it. The address says which. */
export default function BasketDesk({
  initialId,
  stocks,
  peg,
  geoBlocked,
}: {
  initialId: string;
  stocks: Record<string, StockInfo>;
  peg: Record<string, PegHealth>;
  geoBlocked: boolean;
}) {
  const params = useSearchParams();
  const mode = tradeMode(params.get("mode"));
  const from = known(params.get("from"));
  const symbol = params.get("symbol") ?? undefined;
  // No basket in the link: open the one you looked at last time.
  const [last, setLast] = useState<string>();
  useEffect(() => {
    try {
      setLast(known(localStorage.getItem("sp-last-basket")));
    } catch {}
  }, []);
  const id = known(params.get("basket")) ?? last ?? initialId;
  const basket = BASKETS.find((b) => b.id === id) ?? BASKETS[0];
  const pick = (next: string) => {
    try {
      localStorage.setItem("sp-last-basket", next);
    } catch {}
    const u = new URL(window.location.href);
    u.searchParams.set("basket", next);
    u.searchParams.delete("symbol");
    window.history.replaceState(null, "", u);
  };

  return (
    <div id="desk" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 0 }}>
      <div role="tablist" aria-label="Baskets" className="desk-chips">
        {BASKETS.map((b) => {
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
      {/* Two separate boxes side by side, same height: the basket (with its live numbers) and the trade box. */}
      <div
        className="desk-two"
      >
        <div className="card pad">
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

        <div id="trade" className="card desk-trade">
          <div className="desk-body">
            {mode === "buy" ? (
              <PortCard key={id} geoBlocked={geoBlocked} basket={basket} onPick={pick} />
            ) : mode === "sell" ? (
              <SellCard key={id + (symbol ?? "")} basket={basket} stocks={stocks} geoBlocked={geoBlocked} initialSymbol={symbol} onPick={pick} />
            ) : (
              <RotateCard key={id + (from ?? "")} to={basket} stocks={stocks} geoBlocked={geoBlocked} initialFrom={from} onPick={pick} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
