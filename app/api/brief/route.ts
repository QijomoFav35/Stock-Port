/**
 * GET /api/brief: the Monday gap brief, a paid resource for AI agents.
 * Without payment: 402 with price, payee and a one-time memo (lib/paywall.ts).
 * With header X-PAYMENT: <tx hash of a SpendAgent payment>: the brief, read live from Base.
 */
import { NextResponse, type NextRequest } from "next/server";
import { PAYWALL_ON, paymentRequired, verifyPayment } from "@/lib/paywall";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { UNIVERSE } from "@/lib/baskets";
import { getPegHealth } from "@/lib/pegHealth";
import { marketClosed, untilFlip } from "@/lib/marketClock";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";
const TAG = "gap";

export async function GET(req: NextRequest) {
  if (!PAYWALL_ON) return NextResponse.json({ error: "not_configured", message: "The paid brief isn't switched on yet." }, { status: 503 });
  const pay = req.headers.get("x-payment");
  if (!pay) {
    const body = paymentRequired(TAG, "/api/brief", "Monday gap brief: pool price vs NAV for every Stock Port stock, ranked by gap risk");
    return NextResponse.json(body, { status: 402, headers: { "x-payment-required": "spend-agent" } });
  }
  try {
    const v = await verifyPayment(pay.trim(), TAG);
    if (!v.ok) return NextResponse.json({ error: "payment_invalid", message: v.why }, { status: 402 });
    const all = await listTokenizedStocks();
    const peg = await getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)));
    const now = Date.now();
    const rows = peg
      .filter((p) => p.spreadPct !== undefined)
      .sort((a, b) => Math.abs(b.spreadPct!) - Math.abs(a.spreadPct!))
      .map((p) => ({ symbol: p.symbol, pool: p.poolPrice, nav: p.refPrice, gapPct: Number(p.spreadPct!.toFixed(2)), status: p.status, poolUsdc: p.poolUsdc }));
    const top = rows[0];
    return NextResponse.json({
      paidBy: v.user,
      at: new Date(now).toISOString(),
      marketClosed: marketClosed(now),
      nextFlipInMin: Math.round(untilFlip(now) / 60000),
      headline: top
        ? `${top.symbol} has the widest gap: pool ${top.gapPct > 0 ? "above" : "below"} NAV by ${Math.abs(top.gapPct)}%. ${rows.filter((r) => Math.abs(r.gapPct) >= 1).length} of ${rows.length} stocks are 1% or more off NAV.`
        : "No pool data right now.",
      stocks: rows,
    });
  } catch (e) {
    return NextResponse.json({ error: "brief_failed", message: logAndMask("brief", e) }, { status: 502 });
  }
}
