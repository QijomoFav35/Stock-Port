"use client";
/** The candlestick chart, drawn with TradingView's open source library. The last candle follows the mark price. */
import { useEffect, useRef, useState } from "react";
import type { CandlestickData, IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { perpCandles, type Candle, type Interval } from "@/lib/perpMarkets";

const TIMES: [Interval, string, number][] = [
  ["5", "5m", 4 * 86_400],
  ["60", "1h", 21 * 86_400],
  ["1D", "D", 400 * 86_400],
];
const STEP: Record<Interval, number> = { "5": 300, "60": 3_600, "1D": 86_400 };

export default function PerpsChart({ feed, name, price }: { feed: string; name: string; price?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(null);
  const series = useRef<ISeriesApi<"Candlestick">>(null);
  const last = useRef<Candle>(null);
  const [span, setSpan] = useState<Interval>("60");
  const [made, setMade] = useState(false);
  const [state, setState] = useState<"wait" | "ok" | "none">("wait");

  useEffect(() => {
    let dead = false;
    void import("lightweight-charts").then((k) => {
      if (dead || !box.current) return;
      const c = k.createChart(box.current, {
        autoSize: true,
        layout: { background: { color: "transparent" }, textColor: "#5b616e", fontFamily: "var(--font-inter), system-ui, sans-serif", fontSize: 11 },
        grid: { vertLines: { color: "#eef0f3" }, horzLines: { color: "#eef0f3" } },
        rightPriceScale: { borderColor: "#dee1e7" },
        timeScale: { borderColor: "#dee1e7", timeVisible: true, secondsVisible: false, rightOffset: 4 },
        // The page scrolls normally when a finger starts on the chart.
        handleScroll: { vertTouchDrag: false },
      });
      chart.current = c;
      series.current = c.addSeries(k.CandlestickSeries, { upColor: "#16a34a", borderUpColor: "#16a34a", wickUpColor: "#16a34a", downColor: "#dc2626", borderDownColor: "#dc2626", wickDownColor: "#dc2626" });
      setMade(true);
    });
    return () => {
      dead = true;
      chart.current?.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    if (!made || !feed) return;
    let dead = false;
    last.current = null;
    setState("wait");
    const back = TIMES.find(([k]) => k === span)![2];
    perpCandles(feed, span, Math.floor(Date.now() / 1000) - back).then(
      (rows) => {
        if (dead || !series.current) return;
        series.current.setData(rows as unknown as CandlestickData<UTCTimestamp>[]);
        chart.current?.timeScale().setVisibleLogicalRange({ from: rows.length - 70, to: rows.length + 3 });
        last.current = rows[rows.length - 1] ?? null;
        setState(rows.length ? "ok" : "none");
      },
      () => !dead && setState("none"),
    );
    return () => {
      dead = true;
    };
  }, [made, feed, span]);

  useEffect(() => {
    const l = last.current;
    if (!price || !l || !series.current) return;
    const now = Math.floor(Date.now() / 1000);
    const next = l.time + STEP[span] <= now && span !== "1D";
    const c = next ? { time: now - (now % STEP[span]), open: l.close, high: Math.max(l.close, price), low: Math.min(l.close, price), close: price } : { ...l, high: Math.max(l.high, price), low: Math.min(l.low, price), close: price };
    last.current = c;
    series.current.update({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });
  }, [price, span, state]);

  return (
    <div className="px-chart">
      <div className="px-times" role="group" aria-label="Chart interval">
        {TIMES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={k === span} onClick={() => setSpan(k)}>
            {label}
          </button>
        ))}
      </div>
      <div ref={box} className="px-canvas" role="img" aria-label={`${name} price chart`} />
      {state === "none" && <p className="px-empty">Chart is unavailable right now.</p>}
    </div>
  );
}
