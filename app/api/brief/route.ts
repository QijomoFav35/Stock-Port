/**
 * GET /api/brief: the Monday gap brief, a paid resource for AI agents. Two ways to pay, same 402 answer:
 *  - Standard x402 (lib/x402.ts): sign a USDC TransferWithAuthorization, retry with PAYMENT-SIGNATURE or X-PAYMENT.
 *    Any x402 client works as is.
 *  - Stock-backed (lib/paywall.ts): pay with SpendAgent.spend (USDC borrowed against your stocks), retry with
 *    X-PAYMENT: <tx hash>.
 */
import { NextResponse, type NextRequest } from "next/server";
import { PAYWALL_ON, paymentRequired, verifyPayment } from "@/lib/paywall";
import { X402_ON, isX402Header, settleX402, settlementHeaders, x402Required } from "@/lib/x402";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { UNIVERSE } from "@/lib/baskets";
import { getPegHealth } from "@/lib/pegHealth";
import { marketNow } from "@/lib/marketSession";
import { BRIEF_DESCRIPTION as DESCRIPTION, BRIEF_EXAMPLE, BRIEF_SCHEMA, SITE_URL } from "@/lib/briefInfo";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";
const TAG = "gap";

async function brief(paidBy: string, via: string) {
  const all = await listTokenizedStocks();
  const peg = await getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)));
  const now = Date.now();
  const rows = peg
    .filter((p) => p.spreadPct !== undefined)
    .sort((a, b) => Math.abs(b.spreadPct!) - Math.abs(a.spreadPct!))
    .map((p) => ({ symbol: p.symbol, pool: p.poolPrice, nav: p.refPrice, gapPct: Number(p.spreadPct!.toFixed(2)), status: p.status, poolUsdc: p.poolUsdc }));
  const top = rows[0];
  return {
    paidBy,
    via,
    at: new Date(now).toISOString(),
    ...marketNow(now),
    headline: top
      ? `${top.symbol} has the widest gap: pool ${top.gapPct > 0 ? "above" : "below"} NAV by ${Math.abs(top.gapPct)}%. ${rows.filter((r) => Math.abs(r.gapPct) >= 1).length} of ${rows.length} stocks are 1% or more off NAV.`
      : "No pool data right now.",
    stocks: rows,
  };
}

export async function GET(req: NextRequest) {
  if (!PAYWALL_ON && !X402_ON) return NextResponse.json({ error: "not_configured", message: "The paid brief isn't switched on yet." }, { status: 503 });
  const pay = (req.headers.get("payment-signature") || req.headers.get("x-payment") || "").trim();
  // The public address, not the one behind Render's proxy: directories check that it matches.
  const url = `${SITE_URL}/api/brief`;

  if (!pay) {
    const x = X402_ON ? x402Required(url, DESCRIPTION, { schema: BRIEF_SCHEMA, example: BRIEF_EXAMPLE }) : undefined;
    const body = { ...(x?.v1 ?? { error: "payment_required" }), ...(PAYWALL_ON ? { spendAgent: paymentRequired(TAG, "/api/brief", DESCRIPTION) } : {}) };
    return NextResponse.json(body, {
      status: 402,
      headers: { ...(x ? { "PAYMENT-REQUIRED": x.header, "Access-Control-Expose-Headers": "PAYMENT-REQUIRED" } : {}), "x-payment-required": X402_ON ? "x402" : "spend-agent" },
    });
  }

  try {
    if (isX402Header(pay)) {
      if (!X402_ON) return NextResponse.json({ error: "payment_invalid", message: "x402 isn't switched on yet; pay with the Spend Agent." }, { status: 402 });
      const s = await settleX402(pay);
      if (!s.ok) return NextResponse.json({ x402Version: s.version, error: "payment_invalid", message: s.why }, { status: 402 });
      return NextResponse.json(await brief(s.payer, "x402"), { headers: settlementHeaders(s) });
    }
    const v = await verifyPayment(pay, TAG);
    if (!v.ok) return NextResponse.json({ error: "payment_invalid", message: v.why }, { status: 402 });
    return NextResponse.json(await brief(v.user, "spend-agent"));
  } catch (e) {
    return NextResponse.json({ error: "brief_failed", message: logAndMask("brief", e) }, { status: 502 });
  }
}
