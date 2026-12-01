/** GET /api/basket-pulse: past returns, Aave earn and borrow cost, and a short read for every basket. */
import { NextResponse } from "next/server";
import { getBasketPulse } from "@/lib/basketPulse";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const p = await getBasketPulse();
    return NextResponse.json({ ok: true, baskets: p.baskets, asOf: p.asOf }, { headers: { "cache-control": "public, max-age=120" } });
  } catch (e) {
    console.error("[basket-pulse]", e);
    return NextResponse.json({ ok: false, message: "Basket numbers are unavailable right now." }, { status: 502 });
  }
}
