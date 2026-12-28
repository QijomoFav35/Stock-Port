"use client";
/**
 * Buy and Sell on a stock's own page. The page stays light: wallet code loads when someone taps Buy or Sell, or arrives
 * from a link that already says so (/stocks/nvdac?side=sell#trade).
 */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { Basket } from "@/lib/baskets";
import type { StockInfo } from "@/components/BasketDesk";

const Island = dynamic(() => import("@/components/StockTradeIsland"), { ssr: false, loading: () => <div className="skel" style={{ margin: 24, height: 360, borderRadius: 18 }} /> });

export default function StockTrade({ stock, basket, halted }: { stock: StockInfo; basket: Basket; halted?: boolean }) {
  const [side, setSide] = useState<"buy" | "sell">();
  const [geoBlocked, setGeoBlocked] = useState<boolean>();
  const [regionError, setRegionError] = useState(false);
  useEffect(() => {
    const read = () => {
      const want = new URLSearchParams(window.location.search).get("side");
      if (want === "sell" || want === "buy") setSide(want);
      else if (window.location.hash === "#trade") setSide("buy");
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
  }, []);
  /** Kept in the address, so a refresh opens the same side. */
  const pick = (next: "buy" | "sell") => {
    setSide(next);
    const u = new URL(window.location.href);
    u.searchParams.set("side", next);
    window.history.replaceState(null, "", u);
  };
  // The page is prebuilt for everyone, so the region is asked for when the box opens. The trade routes check it again.
  useEffect(() => {
    if (!side || geoBlocked !== undefined || regionError) return;
    fetch("/api/geo", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { tradingBlocked?: boolean }) => setGeoBlocked(j.tradingBlocked !== false))
      .catch(() => setRegionError(true));
  }, [side, geoBlocked, regionError]);
  return (
    <div id="trade" className="card desk-trade">
      {halted && (
        <p className="err" role="status" style={{ margin: "20px 24px 0" }}>
          {stock.symbol} is halted by the issuer. Buying opens again when it resumes.
        </p>
      )}
      {side ? (
        <div role="tablist" aria-label="Buy or sell" className="desk-tabs">
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => pick(s)}>
              {s === "buy" ? "Buy" : "Sell"} {stock.symbol}
            </button>
          ))}
        </div>
      ) : (
        <div className="stk-sides">
          <button type="button" className="btn btn-blue" onClick={() => pick("buy")}>
            Buy {stock.symbol}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => pick("sell")}>
            Sell
          </button>
        </div>
      )}
      {side && (
        <div className="desk-body">
          {regionError ? (
            <p className="err" role="alert" style={{ margin: 24 }}>
              We couldn&apos;t check your region.{" "}
              <button type="button" className="linkish" onClick={() => setRegionError(false)}>
                Try again
              </button>
            </p>
          ) : geoBlocked === undefined ? <div className="skel" style={{ margin: 24, height: 360, borderRadius: 18 }} /> : <Island key={side} side={side} stock={stock} basket={basket} geoBlocked={geoBlocked} halted={halted} />}
        </div>
      )}
    </div>
  );
}
