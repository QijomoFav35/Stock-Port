"use client";
/**
 * The chart on a stock's own page. A plain drawing comes with the page, the live chart takes over once the page is idle
 * and the chart is on screen, so the page itself stays light.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import PerpsStill from "@/components/PerpsStill";
import type { Candle } from "@/lib/perpMarkets";
import { useTr } from "@/components/LangProvider";

const Live = lazy(() => import("@/components/PerpsChart"));

export default function StockChart({
  symbol,
  feed,
  name,
  first,
  shares = 1,
}: {
  symbol: string;
  feed: string;
  name: string;
  first: Candle[];
  /** Shares in one token. The chart follows the token, like every other price on the page. */
  shares?: number;
}) {
  const tr = useTr();
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      seen.disconnect();
      timer = setTimeout(() => setLive(true), 600);
    });
    seen.observe(box.current);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
    };
  }, []);
  const still = <PerpsStill rows={first} />;
  return (
    <div ref={box} className="card stk-chart">
      <div className="stk-src">{shares === 1 ? tr.rich("{0} perp price", name) : tr.rich("{0} perp price for {1} shares", name, String(shares))}</div>
      {live ? (
        <Suspense fallback={still}>
          <Live symbol={symbol} feed={feed} name={name} first={first.length ? first : undefined} calm times={shares} />
        </Suspense>
      ) : (
        still
      )}
    </div>
  );
}
