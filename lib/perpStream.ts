"use client";
/** A price counts as live for this long. After that the order form waits for a new one. */
const LIVE_MS = 20_000;
/** Live mark prices from Veranta's stream (about five a second), shown a few times a second while the tab is visible. */
import { useEffect, useRef, useState } from "react";
import { perpPrice } from "@/lib/perpMarkets";
import type { PerpMarket } from "@/lib/perps";

const STREAM = "https://feed-v3.veranta.xyz/v1/stream?price_feed_ids=";
const SHOW_MS = 350;
type Tick = { priceFeeds?: { priceFeedId?: number; price?: string; exponent?: number }[] };

export function useMarks(markets: PerpMarket[], symbols: string[]) {
  const [live, setLive] = useState<Record<string, number>>({});
  /** When each stock's own price last came in. One busy stock says nothing about another. */
  const at = useRef<Record<string, number>>({});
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
    const take = (symbol: string, price: number) => {
      next[symbol] = price;
      at.current[symbol] = Date.now();
    };
    const old = (symbol: string, ms: number) => Date.now() - (at.current[symbol] ?? 0) > ms;
    const show = () => {
      const fresh = { ...next };
      for (const k of Object.keys(next)) delete next[k];
      setLive((x) => {
        const gone = Object.keys(x).some((k) => old(k, LIVE_MS));
        if (!gone && !Object.entries(fresh).some(([k, v]) => x[k] !== v)) return x;
        return Object.fromEntries(Object.entries({ ...x, ...fresh }).filter(([k]) => !old(k, LIVE_MS)));
      });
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
            take(symbol, price);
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
    // A stock the stream is silent about (a blocker, an old network, one feed down): ask for its price instead.
    const ask = setInterval(() => {
      if (document.visibilityState !== "visible" ) return;
      for (const m of wanted) if (old(m.symbol, 6_000)) void perpPrice(m.pair).then((p) => p && take(m.symbol, p));
    }, 3_000);
    return () => {
      close();
      clearInterval(shower);
      clearInterval(ask);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [key]);
  /** `isLive` false = the price on screen is the last one from the market list, not good enough for an order. */
  return { markOf: (s: string) => live[s] ?? markets.find((m) => m.symbol === s)?.price, isLive: (s: string) => live[s] !== undefined };
}
