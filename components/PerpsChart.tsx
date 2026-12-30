"use client";
/** The candlestick chart, drawn with TradingView's open source library. The last candle follows the mark price. */
import { useEffect, useRef, useState } from "react";
import type { CandlestickData, IChartApi, IPriceLine, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { StillCandles } from "@/components/PerpsStill";
import { REACH, perpCandles, type Candle, type Interval } from "@/lib/perpMarkets";
import type { Theme } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { useTr } from "@/components/LangProvider";

const TIMES: [Interval, string][] = [
  ["5", "5m"],
  ["15", "15m"],
  ["60", "1h"],
  ["240", "4h"],
  ["D", "D"],
];
const STEP: Record<Interval, number> = { "5": 300, "15": 900, "60": 3_600, "240": 14_400, D: 86_400 };
const MAS = [
  { n: 20, color: "#f59e0b" },
  { n: 50, color: "#4d7cff" },
] as const;
/** Lines and small text of the chart. It is drawn on a canvas, so the page's styles don't reach it. */
const LOOK = {
  day: { text: "#5b616e", grid: "#eef0f3", edge: "#dee1e7" },
  night: { text: "#a3b5c6", grid: "#263646", edge: "#34465a" },
};
const look = (t: Theme) => ({
  layout: { textColor: LOOK[t].text },
  grid: { vertLines: { color: LOOK[t].grid }, horzLines: { color: LOOK[t].grid } },
  rightPriceScale: { borderColor: LOOK[t].edge },
  timeScale: { borderColor: LOOK[t].edge },
});
const average = (rows: Candle[], n: number, i: number) => {
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += rows[k].close;
  return s / n;
};
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export type ChartLine = { label: string; price: number; color: string };

const library = () => import("lightweight-charts");
if (typeof window !== "undefined") void library().catch(() => {}); // while the page is still starting up

/** Through our server, which keeps a copy. If that fails, straight from Veranta. */
async function load(symbol: string, feed: string, span: Interval): Promise<Candle[]> {
  try {
    const r = await fetch(`/api/perps/candles?stock=${symbol}&interval=${span}`, { signal: AbortSignal.timeout(40_000) });
    const rows = r.ok ? ((await r.json()).candles as Candle[]) : [];
    if (rows.length) return rows;
  } catch {}
  return perpCandles(feed, span, Math.floor(Date.now() / 1000) - REACH[span]);
}

/** Charts this visitor has already seen, or will likely open next, are kept so they show at once. */
const kept = new Map<string, { at: number; rows: Candle[] }>();
const running = new Map<string, Promise<Candle[]>>();
function candles(symbol: string, feed: string, span: Interval): Promise<Candle[]> {
  const key = `${symbol}:${span}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < 15_000) return Promise.resolve(hit.rows);
  let job = running.get(key);
  if (!job) {
    job = load(symbol, feed, span)
      .then((rows) => {
        if (rows.length) kept.set(key, { at: Date.now(), rows });
        return rows;
      })
      .finally(() => running.delete(key));
    running.set(key, job);
  }
  return job;
}
export const prefetchChart = (symbol: string, feed: string) => void candles(symbol, feed, "60").catch(() => {});

export default function PerpsChart({ symbol, feed, name, price, lines, first, calm, times = 1 }: { symbol: string; feed: string; name: string; price?: number; lines?: ChartLine[]; /** One hour candles that came with the page. */ first?: Candle[]; /** Reads the other intervals only when someone taps them. */ calm?: boolean; /** Shares in one token, for a chart per token. */ times?: number }) {
  const tr = useTr();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const rows_ = useRef<Candle[]>([]);
  const mas = useRef<ISeriesApi<"Line">[]>([]);
  /** The candle under the pointer. Without one, the newest. */
  const [over, setOver] = useState<Candle>();
  const [ma, setMa] = useState(false);
  const [big, setBig] = useState(false);
  const [canBig, setCanBig] = useState(false);
  const chart = useRef<IChartApi>(null);
  const series = useRef<ISeriesApi<"Candlestick">>(null);
  const last = useRef<Candle>(null);
  const [span, setSpan] = useState<Interval>("60");
  const [made, setMade] = useState(false);
  const [again, setAgain] = useState(0);
  const [state, setState] = useState<"wait" | "ok" | "none">("wait");

  useEffect(() => {
    let dead = false;
    void library().then((k) => {
      if (dead || !box.current) return;
      const c = k.createChart(box.current, {
        autoSize: true,
        layout: { background: { color: "transparent" }, fontFamily: "var(--font-inter), system-ui, sans-serif", fontSize: 11 },
        timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 4 },
        // The page scrolls normally when a finger starts on the chart.
        handleScroll: { vertTouchDrag: false },
      });
      chart.current = c;
      series.current = c.addSeries(k.CandlestickSeries, { upColor: "#16a34a", borderUpColor: "#16a34a", wickUpColor: "#16a34a", downColor: "#dc2626", borderDownColor: "#dc2626", wickDownColor: "#dc2626" });
      mas.current = MAS.map(({ color }) => c.addSeries(k.LineSeries, { color, lineWidth: 1, visible: false, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }));
      c.subscribeCrosshairMove((e) => {
        const d = series.current && (e.seriesData.get(series.current) as CandlestickData<UTCTimestamp> | undefined);
        setOver(d ? { time: d.time as number, open: d.open, high: d.high, low: d.low, close: d.close } : undefined);
      });
      setMade(true);
    });
    setCanBig(document.fullscreenEnabled === true);
    const full = () => setBig(!!frame.current && document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", full);
    return () => {
      dead = true;
      document.removeEventListener("fullscreenchange", full);
      mas.current = [];
      chart.current?.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  const theme = useTheme();
  useEffect(() => {
    if (made) chart.current?.applyOptions(look(theme));
  }, [made, theme]);

  useEffect(() => {
    if (!made || !feed) return;
    let dead = false;
    last.current = null;
    const draw = (read: Candle[], place: boolean) => {
      if (dead || !series.current || !read.length) return;
      const rows = times === 1 ? read : read.map((r) => ({ time: r.time, open: r.open * times, high: r.high * times, low: r.low * times, close: r.close * times }));
      series.current.setData(rows as unknown as CandlestickData<UTCTimestamp>[]);
      if (place) chart.current?.timeScale().setVisibleLogicalRange({ from: rows.length - 70, to: rows.length + 3 });
      last.current = rows[rows.length - 1];
      rows_.current = rows.slice();
      MAS.forEach(({ n }, i) => mas.current[i]?.setData(rows.flatMap((r, k) => (k >= n - 1 ? [{ time: r.time as UTCTimestamp, value: average(rows, n, k) }] : []))));
      setState("ok");
    };
    // What is already here goes up at once, and the newest set follows without moving the view.
    const now = kept.get(`${symbol}:${span}`)?.rows ?? (span === "60" ? first : undefined);
    if (now?.length) draw(now, true);
    else {
      setState("wait");
      series.current?.setData([]);
      rows_.current = [];
      mas.current.forEach((s) => s.setData([]));
    }
    candles(symbol, feed, span).then(
      (rows) => (rows.length || now?.length ? draw(rows, !now?.length || rows.length !== now.length) : !dead && setState("none")),
      () => !dead && !now?.length && setState("none"),
    );
    // The stream moves the last candle. Once a minute the finished ones are read again.
    const again = setInterval(() => document.visibilityState === "visible" && candles(symbol, feed, span).then((rows) => draw(rows, false), () => {}), 60_000);
    // The other intervals, ready before someone taps them.
    const ahead = calm ? undefined : setTimeout(() => TIMES.forEach(([k]) => k !== span && void candles(symbol, feed, k).catch(() => {})), 1_500);
    return () => {
      dead = true;
      clearInterval(again);
      clearTimeout(ahead);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made, symbol, feed, span, again, times]);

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
    const all = rows_.current;
    if (all.length) {
      if (next) all.push(c);
      else all[all.length - 1] = c;
      MAS.forEach(({ n }, i) => all.length >= n && mas.current[i]?.update({ time: c.time as UTCTimestamp, value: average(all, n, all.length - 1) }));
    }
    series.current.update({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });
  }, [price, span, state]);

  useEffect(() => {
    if (made) mas.current.forEach((s) => s.applyOptions({ visible: ma }));
  }, [made, ma]);

  const c = over ?? (state === "ok" ? last.current : null);
  const move = c ? ((c.close - c.open) / c.open) * 100 : 0;
  return (
    <div className="px-chart" ref={frame}>
      <div className="px-times" role="group" aria-label={tr("Chart interval")}>
        {TIMES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={k === span} onClick={() => setSpan(k)}>
            {tr(label)}
          </button>
        ))}
        <span className="px-tools">
          <button type="button" aria-pressed={ma} title={tr("Moving averages, 20 and 50 candles")} onClick={() => setMa(!ma)}>{tr("MA")}</button>
          {canBig && (
            <button type="button" aria-label={big ? tr("Leave full screen") : tr("Full screen")} title={big ? tr("Leave full screen") : tr("Full screen")} onClick={() => void (big ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {})}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d={big ? "M5 1v4H1M9 1v4h4M5 13V9H1M9 13V9h4" : "M1 5V1h4M13 5V1H9M1 9v4h4M13 9v4H9"} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </span>
      </div>
      <div className="px-ohlc num" aria-hidden="true">
        {c &&
          (["open", "high", "low", "close"] as const).map((k) => (
            <span key={k}>
              {tr(k[0].toUpperCase())} <b className={c.close >= c.open ? "px-up" : "px-down"}>{money(c[k])}</b>
            </span>
          ))}
        {c && <b className={c.close >= c.open ? "px-up" : "px-down"}>{tr(`${move < 0 ? "−" : "+"}${Math.abs(move).toFixed(2)}%`)}</b>}
        {ma && MAS.map(({ n, color }) => <b key={n} style={{ color }}>{tr(`MA ${n}`)}</b>)}
      </div>
      <div ref={box} className="px-canvas" role="group" aria-label={tr(`${name} price chart`)}>
        {!made && <StillCandles rows={first} />}
      </div>
      {state === "none" && (
        <p className="px-empty">{tr("The chart didn't load.")}{" "}
          <button type="button" className="linkish" onClick={() => setAgain((n) => n + 1)}>{tr("Try again")}</button>
        </p>
      )}
    </div>
  );
}
