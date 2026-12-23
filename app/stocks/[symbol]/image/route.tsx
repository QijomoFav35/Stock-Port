/** GET /stocks/<symbol>/image: 1200×630 PNG of a stock's bull and bear case, for sharing. */
import { ImageResponse } from "next/og";
import { UNIVERSE } from "@/lib/baskets";
import { companyName, ticker } from "@/lib/insights";
import { getThesis, view } from "@/lib/thesis";

export const dynamic = "force-dynamic";

const FIN = "M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z";
const cut = (s: string) => (s.length <= 125 ? s : `${s.slice(0, s.lastIndexOf(" ", 122)).replace(/[,.;]$/, "")}…`);

export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const raw = (await params).symbol.toLowerCase();
  const symbol = UNIVERSE.find((s) => s.toLowerCase() === raw);
  const saved = symbol && (await getThesis(symbol));
  if (!symbol || !saved) return new Response("No bull and bear case for this stock right now.", { status: 404 });
  const t = view(saved);
  const on = new Date(t.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  const side = (title: string, points: string[], bg: string, mark: string) => (
    <div style={{ display: "flex", flexDirection: "column", width: 520, padding: "26px 30px", borderRadius: 28, background: bg, gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 30, fontWeight: 700 }}>
        <div style={{ width: 16, height: 16, borderRadius: 8, background: mark }} />
        {title}
      </div>
      {points.map((p) => (
        <div key={p} style={{ display: "flex", fontSize: 21, lineHeight: 1.35 }}>
          {cut(p)}
        </div>
      ))}
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "44px 66px", background: "#FFFFFF", color: "#0A0B0D", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", fontSize: 46, fontWeight: 700 }}>{`${companyName(symbol)} (${ticker(symbol)}): bull vs bear`}</div>
          <svg width="48" height="48" viewBox="20 20 166 166">
            <path d={FIN} fill="#0000FF" />
            <path d="M40 200 L130 0 M70 200 L160 0" stroke="#FFFFFF" strokeWidth="7" />
          </svg>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          {side("Bull case", t.bull, "#EEF8E0", "#66C800")}
          {side("Bear case", t.bear, "#FFECE8", "#FC401F")}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, color: "#5B616E" }}>
          <span>{on}</span>
          <span>stockport.pro · built on Base · Not financial advice</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=300" } },
  );
}
