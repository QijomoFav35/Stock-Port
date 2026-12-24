/**
 * Server only. The Stock Port PNL card, 1200×630. The price path of the trade is the waterline, and our sail stands on it.
 * Every number comes from the caller, which reads it from Veranta or Base.
 */
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import QRCode from "qrcode";
import { usd } from "@/lib/format";
import { perpCandles, type Interval } from "@/lib/perpMarkets";
import { perpTicker, type PerpSide } from "@/lib/perps";
import { CARD_STYLES, type CardStyle } from "@/lib/pnlStyles";
import { stockIcon } from "@/lib/stockIcons";
import { stockColors } from "@/lib/stockColors";

export type PnlCard = {
  symbol: string;
  side: PerpSide;
  lev: number;
  entry: number;
  /** Exit price, or the mark price while the position is open. */
  last: number;
  open: boolean;
  roe: number;
  /** Left out unless the person chose to show it. */
  pnl?: number;
  from?: number;
  to: number;
  held?: string;
  how?: string;
  link: string;
};

const W = 1200;
const H = 630;
const root = (...p: string[]) => join(process.cwd(), ...p);
const files = new Map<string, Promise<Buffer>>();
const file = (p: string) => {
  let f = files.get(p);
  if (!f) files.set(p, (f = readFile(p)));
  return f;
};

/** Closing prices around the trade, in steps that fit its length. */
async function pathOf(feed: string | undefined, from: number, to: number): Promise<{ time: number; close: number }[]> {
  if (!feed) return [];
  const pad = Math.max(3 * 3_600, (to - from) * 0.45);
  const span = to - from + 2 * pad;
  const step: Interval = span < 86_400 ? "5" : span < 4 * 86_400 ? "15" : span < 16 * 86_400 ? "60" : span < 60 * 86_400 ? "240" : "D";
  return perpCandles(feed, step, Math.floor(from - pad), Math.floor(Math.min(to + pad, Date.now() / 1000))).catch(() => []);
}

/** A soft line through the points. */
function smooth(p: [number, number][]) {
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1];
    const [x1, y1] = p[i];
    const mid = (x0 + x1) / 2;
    d += `C${mid.toFixed(1)} ${y0.toFixed(1)} ${mid.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

function qr(text: string, size: number, color: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = modules.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
      <path d={d} fill={color} />
    </svg>
  );
}

const pct = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(Math.abs(n) < 100 ? 2 : 1)}%`;
const FIN = "M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z";

export async function pnlCard(c: PnlCard, feed: string | undefined, style: CardStyle, headers: Record<string, string>) {
  const s = CARD_STYLES[style];
  const [tint] = stockColors(c.symbol);
  const icon = stockIcon(c.symbol);
  const [bold, semi, text, logo, rows] = await Promise.all([
    file(root("app/fonts/og-montserrat-700.ttf")),
    file(root("app/fonts/og-montserrat-600.ttf")),
    file(root("app/fonts/og-inter-500.ttf")),
    icon ? file(root("public", icon)).then((b) => `data:image/${icon.endsWith("svg") ? "svg+xml" : "png"};base64,${b.toString("base64")}`) : undefined,
    pathOf(feed, c.from ?? c.to - 6 * 3_600, c.to),
  ]);

  // The waterline: right two thirds of the card, highest price at the top.
  const X0 = 610;
  const X1 = W - 84;
  const T0 = 210;
  const T1 = 452;
  const all = rows.length > 2 ? rows : [{ time: c.to - 60, close: c.entry }, { time: c.to, close: c.last }, { time: c.to + 60, close: c.last }];
  const [a, b] = [all[0].time, all[all.length - 1].time];
  const [lo, hi] = [Math.min(...all.map((r) => r.close), c.entry, c.last), Math.max(...all.map((r) => r.close), c.entry, c.last)];
  const x = (t: number) => X0 + ((Math.min(b, Math.max(a, t)) - a) / (b - a || 1)) * (X1 - X0);
  const y = (p: number) => T1 - ((p - lo) / (hi - lo || 1)) * (T1 - T0);
  const thin = all.filter((_, i) => i % Math.ceil(all.length / 60) === 0 || i === all.length - 1);
  const at = thin.map((r): [number, number] => [x(r.time), y(r.close)]);
  const line = smooth([...at, [W + 10, at[at.length - 1][1]]]);
  const good = c.roe >= 0;
  const mark = good ? s.up : s.down;
  const dot = (t: number | undefined, p: number, filled: boolean) => (t === undefined ? null : <circle cx={x(t)} cy={y(p)} r={11} fill={filled ? mark : s.bg} stroke={mark} strokeWidth={5} />);
  const cell = (label: string, value: string) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 21, color: s.soft }}>{label}</span>
      <span style={{ fontSize: 31, color: s.ink }}>{value}</span>
    </div>
  );
  const big = pct(c.roe);

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", position: "relative", background: s.back, color: s.ink, fontFamily: "Inter" }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0 }}>
          <defs>
            <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={s.water} stopOpacity="0" />
              <stop offset="0.35" stopColor={s.water} stopOpacity={s.depth} />
              <stop offset="1" stopColor={s.water} stopOpacity={s.depth} />
            </linearGradient>
            <linearGradient id="edge" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={mark} stopOpacity="0" />
              <stop offset="0.25" stopColor={mark} stopOpacity="1" />
              <stop offset="1" stopColor={mark} stopOpacity="1" />
            </linearGradient>
            <mask id="cuts" maskUnits="userSpaceOnUse" x="0" y="0" width="210" height="210">
              <rect width="210" height="210" fill="#fff" />
              <path d="M40 200 L130 0 M70 200 L160 0" stroke="#000" strokeWidth="7" />
            </mask>
            <radialGradient id="light" cx="0.82" cy="0.3" r="0.62">
              <stop offset="0" stopColor={style === "port" ? "#5b7bff" : tint} stopOpacity={s.glow} />
              <stop offset="1" stopColor={style === "port" ? "#5b7bff" : tint} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width={W} height={H} fill="url(#light)" />
          <g transform="translate(655 30) scale(2.7)">
            <g mask="url(#cuts)">
              <path d={FIN} fill={style === "night" ? tint : s.sail} fillOpacity={s.sailOpacity} />
            </g>
          </g>
          <path d={`${line}L${W} ${H}L${X0} ${H}Z`} fill="url(#fade)" />
          <path d={line} fill="none" stroke="url(#edge)" strokeWidth={6} strokeLinecap="round" />
          {dot(c.from, c.entry, false)}
          {dot(c.to, c.last, true)}
        </svg>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: W, height: H, padding: "46px 56px 44px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <svg width="42" height="42" viewBox="20 20 166 166">
                <defs>
                  <mask id="small" maskUnits="userSpaceOnUse" x="0" y="0" width="210" height="210">
                    <rect width="210" height="210" fill="#fff" />
                    <path d="M40 200 L130 0 M70 200 L160 0" stroke="#000" strokeWidth="8" />
                  </mask>
                </defs>
                <path d={FIN} fill={s.brand} mask="url(#small)" />
              </svg>
              <span style={{ fontFamily: "Montserrat", fontWeight: 600, fontSize: 25, letterSpacing: 5 }}>STOCK PORT</span>
            </div>
            <span style={{ fontSize: 22, color: s.soft }}>{new Date(c.to * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" })}</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              {logo && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 58, height: 58, borderRadius: 29, background: "#ffffff", border: `1px solid ${s.line}` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logo} width={38} height={38} alt="" style={{ objectFit: "contain" }} />
                </div>
              )}
              <span style={{ fontFamily: "Montserrat", fontWeight: 700, fontSize: 40 }}>{perpTicker(c.symbol)}</span>
              <span style={{ display: "flex", padding: "7px 16px", borderRadius: 10, fontSize: 25, background: s.chip, color: s.ink }}>{`${c.side === "long" ? "Long" : "Short"} ${Number(c.lev.toFixed(1))}x`}</span>
              {(c.open || (c.how && c.how !== "Closed")) && <span style={{ fontSize: 23, color: s.soft }}>{c.open ? "Open" : c.how}</span>}
            </div>
            <span style={{ fontFamily: "Montserrat", fontWeight: 700, fontSize: big.length > 8 ? 124 : 144, letterSpacing: -5, lineHeight: 1.12, marginTop: 6, color: mark }}>{big}</span>
            {c.pnl !== undefined && <span style={{ fontSize: 38, color: s.ink }}>{`${c.pnl < 0 ? "−" : "+"}${usd(Math.abs(c.pnl))}`}</span>}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ display: "flex", gap: 46 }}>
              {cell("Entry Price", usd(c.entry))}
              {cell(c.open ? "Mark Price" : "Exit Price", usd(c.last))}
              {c.held ? cell("Held", c.held) : null}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5 }}>
                <span style={{ fontFamily: "Montserrat", fontWeight: 600, fontSize: 25 }}>stockport.pro</span>
                <span style={{ fontSize: 18, color: s.soft }}>Stock perps on Base</span>
              </div>
              <div style={{ display: "flex", padding: 9, borderRadius: 12, background: "#ffffff" }}>{qr(c.link, 82, "#0a0b0d")}</div>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      headers,
      fonts: [
        { name: "Montserrat", data: bold, weight: 700, style: "normal" },
        { name: "Montserrat", data: semi, weight: 600, style: "normal" },
        { name: "Inter", data: text, weight: 500, style: "normal" },
      ],
    },
  );
}
