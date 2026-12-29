/** The latest candles as a plain drawing. It is part of the page, so it shows before any script has loaded. */
import type { Candle } from "@/lib/perpMarkets";
import { useTr } from "@/components/LangProvider";

const W = 700;
const H = 400;
const SHOWN = 70;

export function StillCandles({ rows }: { rows?: Candle[] }) {
  const c = (rows ?? []).slice(-SHOWN);
  if (c.length < 2) return null;
  const top = Math.max(...c.map((x) => x.high));
  const low = Math.min(...c.map((x) => x.low));
  const y = (p: number) => Number((H * 0.08 + ((top - p) / (top - low || 1)) * H * 0.84).toFixed(1));
  const step = W / (SHOWN + 4);
  const path = (up: boolean, part: "wick" | "body") =>
    c
      .map((x, i) => {
        if (x.close >= x.open !== up) return "";
        const mid = Number(((i + 0.5) * step).toFixed(1));
        if (part === "wick") return `M${mid} ${y(x.high)}V${y(x.low)}`;
        const [a, b] = [y(Math.max(x.open, x.close)), y(Math.min(x.open, x.close))];
        return `M${(mid - step * 0.36).toFixed(1)} ${a}h${(step * 0.72).toFixed(1)}V${Math.max(b, a + 1)}h-${(step * 0.72).toFixed(1)}z`;
      })
      .join("");
  return (
    <svg className="px-still" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {[true, false].map((up) => (
        <g key={String(up)} fill={up ? "#16a34a" : "#dc2626"} stroke={up ? "#16a34a" : "#dc2626"}>
          <path d={path(up, "wick")} vectorEffect="non-scaling-stroke" />
          <path d={path(up, "body")} stroke="none" />
        </g>
      ))}
    </svg>
  );
}

export default function PerpsStill({ rows }: { rows?: Candle[] }) {
  const tr = useTr();
  return (
    <div className="px-chart">
      <div className="px-times" aria-hidden="true">
        {["5m", "15m", "1h", "4h", "D"].map((t) => (
          <button key={t} type="button" tabIndex={-1} aria-pressed={t === "1h"}>
            {tr(t)}
          </button>
        ))}
      </div>
      <div className="px-ohlc" />
      <div className="px-canvas">
        <StillCandles rows={rows} />
      </div>
    </div>
  );
}
