/** GET /miniapp/embed: 1200x800 (3:2) card for Mini App posts. Base Blue, Base palette only. */
import { ImageResponse } from "next/og";

export const revalidate = 86400;

export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0000FF", color: "#fff", padding: 80, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 34, letterSpacing: 10, fontWeight: 700 }}>STOCK PORT</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 86, fontWeight: 800, lineHeight: 1.05 }}>Tokenized stocks on Base.</div>
          <div style={{ display: "flex", fontSize: 40, color: "#3C8AFF" }}>Baskets from $5 · Borrow without selling · Loan Guard · Crews</div>
        </div>
        <div style={{ display: "flex", fontSize: 30, opacity: 0.85 }}>stockport.pro</div>
      </div>
    ),
    { width: 1200, height: 800 },
  );
}
