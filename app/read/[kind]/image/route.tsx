/** GET /read/<kind>/image → 1200×630 PNG of one live Market read card, in that card's signal color. */
import { ImageResponse } from "next/og";
import { getReadCard } from "@/lib/marketRead";
import { TONES } from "@/lib/readCards";

export const dynamic = "force-dynamic";

const FIN = "M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z";

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const r = await getReadCard(kind);
  if (!r) return new Response("This card isn't showing right now.", { status: 404 });
  const { card: c, asOf } = r;
  const t = TONES[c.tone];
  const updated = new Date(asOf).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          background: t.bg,
          color: t.fg,
          fontFamily: "sans-serif",
          border: t.border ? `2px solid ${t.border}` : "none",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width="44" height="44" viewBox="20 20 166 166">
              <path d={FIN} fill={t.fg} />
              <path d="M40 200 L130 0 M70 200 L160 0" stroke={t.bg} strokeWidth="7" />
            </svg>
            <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: 6 }}>STOCK PORT</div>
          </div>
          <div style={{ display: "flex", fontSize: 22, fontWeight: 700, padding: "8px 20px", borderRadius: 999, background: t.chip }}>{c.tag.replace(/^[^A-Za-z$]+/, "")}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2, maxWidth: 1060 }}>{c.headline}</div>
          {c.meter !== undefined && (
            <div style={{ display: "flex", position: "relative", height: 22, width: 900, borderRadius: 999, background: "linear-gradient(90deg,#FC401F,#FFD12F 50%,#66C800)" }}>
              <div style={{ display: "flex", position: "absolute", top: -10, left: (900 * c.meter) / 100 - 6, width: 12, height: 42, borderRadius: 6, background: "#0A0B0D" }} />
            </div>
          )}
          <div style={{ display: "flex", fontSize: 32, lineHeight: 1.35, maxWidth: 1000, opacity: 0.92 }}>{c.line}</div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 20, opacity: 0.85 }}>
          <span>{`${c.source} · ${updated} UTC`}</span>
          <span>stockport.pro · built on Base · Not financial advice</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=300" } },
  );
}
