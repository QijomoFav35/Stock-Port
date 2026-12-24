"use client";
/** Live mark prices from Veranta's stream (about five a second), shown a few times a second while the tab is visible. */
import { useEffect, useRef, useState } from "react";
import { perpPrice } from "@/lib/perpMarkets";
import type { PerpMarket } from "@/lib/perps";

const STREAM = "https://feed-v3.veranta.xyz/v1/stream?price_feed_ids=";
const SHOW_MS = 350;
type Tick = { priceFeeds?: { priceFeedId?: number; price?: string; exponent?: number }[] };

export function useMarks(markets: PerpMarket[], symbols: string[]) {
  const [live, setLive] = useState<Record<string, number>>({});
  const list = useRef(markets);
  useEffect(() => {
    list.current = markets;
  });
  const key = markets.length ? [...new Set(symbols)].filter(Boolean).sort().join() : "";
  useEffect(() => {
    if (!key) return;
    const wanted = list.current.filter((m) => key.split(",").includes(m.symbol));
    const bySource = new Map(wanted.map((m) => [m.live, m.symbol]));
    const next: Record<string, number> = {};
    let source: EventSource | undefined;
    let heard = 0;
    const show = () => {
      if (!Object.keys(next).length) return;
      const fresh = { ...next };
      for (const k of Object.keys(next)) delete next[k];
      setLive((x) => (Object.entries(fresh).some(([k, v]) => x[k] !== v) ? { ...x, ...fresh } : x));
    };
    const open = () => {
      const ids = wanted.map((m) => m.live).filter(Boolean);
      if (source || !ids.length || document.visibilityState !== "visible") return;
      source = new EventSource(STREAM + ids.join(","));
      source.addEventListener("price_update", (e) => {
        try {
          for (const f of (JSON.parse((e as MessageEvent<string>).data) as Tick).priceFeeds ?? []) {
            const symbol = bySource.get(f.priceFeedId);
            const price = Number(f.price) * 10 ** Number(f.exponent);
            if (!symbol || !(price > 0) || !Number.isFinite(price)) continue;
            next[symbol] = price;
            heard = Date.now();
          }
        } catch {}
      });
    };
    const close = () => {
      source?.close();
      source = undefined;
    };
    const seen = () => (document.visibilityState === "visible" ? open() : close());
    open();
    document.addEventListener("visibilitychange", seen);
    const shower = setInterval(show, SHOW_MS);
    // No stream (a blocker, an old network): ask for the price instead.
    const ask = setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - heard < 6_000) return;
      for (const m of wanted) void perpPrice(m.pair).then((p) => p && (next[m.symbol] = p));
    }, 3_000);
    return () => {
      close();
      clearInterval(shower);
      clearInterval(ask);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [key]);
  return (s: string) => live[s] ?? markets.find((m) => m.symbol === s)?.price;
}
