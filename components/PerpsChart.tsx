"use client";
/** The candlestick chart, drawn with TradingView's open source library. The last candle follows the mark price. */
import { useEffect, useRef, useState } from "react";
import type { CandlestickData, IChartApi, IPriceLine, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { REACH, perpCandles, type Candle, type Interval } from "@/lib/perpMarkets";

const TIMES: [Interval, string][] = [
  ["5", "5m"],
  ["15", "15m"],
  ["60", "1h"],
  ["240", "4h"],
  ["D", "D"],
];
const STEP: Record<Interval, number> = { "5": 300, "15": 900, "60": 3_600, "240": 14_400, D: 86_400 };
export type ChartLine = { label: string; price: number; color: string };

/** Through our server, which keeps a copy. If that fails, straight from Veranta. */
async function load(symbol: string, feed: string, span: Interval): Promise<Candle[]> {
  try {
    const r = await fetch(`/api/perps/candles?stock=${symbol}&interval=${span}`, { signal: AbortSignal.timeout(40_000) });
    const rows = r.ok ? ((await r.json()).candles as Candle[]) : [];
    if (rows.length) return rows;
  } catch {}
  return perpCandles(feed, span, Math.floor(Date.now() / 1000) - REACH[span]);
}

export default function PerpsChart({ symbol, feed, name, price, lines }: { symbol: string; feed: string; name: string; price?: number; lines?: ChartLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(null);
  const series = useRef<ISeriesApi<"Candlestick">>(null);
  const last = useRef<Candle>(null);
  const [span, setSpan] = useState<Interval>("60");
  const [made, setMade] = useState(false);
  const [again, setAgain] = useState(0);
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
    series.current?.setData([]);
    load(symbol, feed, span).then(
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
  }, [made, symbol, feed, span, again]);

  // Entry, liquidation and TP/SL of the open position, as on other trading screens.
  const drawn = JSON.stringify(lines ?? []);
  useEffect(() => {
    const s = series.current;
    if (!made || !s) return;
    const all: IPriceLine[] = (JSON.parse(drawn) as ChartLine[]).map((l) => s.createPriceLine({ price: l.price, color: l.color, title: l.label, lineWidth: 1, lineStyle: 2, axisLabelVisible: true }));
    return () => {
      if (series.current === s) all.forEach((l) => s.removePriceLine(l));
    };
  }, [made, drawn]);

  useEffect(() => {
    const l = last.current;
    if (!price || !l || !series.current) return;
    const now = Math.floor(Date.now() / 1000);
    const next = l.time + STEP[span] <= now && span !== "D";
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
      {state === "none" && 
        <p className="px-empty">
          The chart didn&apos;t load.{" "}
          <button type="button" className="linkish" onClick={() => setAgain((n) => n + 1)}>
            Try again
          </button>
        </p>
      }
    </div>
  );
}
