/** GET /api/market-read: the live Market read cards, rebuilt from Base prices, Aave and Fear & Greed. */
import { NextResponse } from "next/server";
import { getMarketRead } from "@/lib/marketRead";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await getMarketRead();
    if (!r) return NextResponse.json({ ok: false, message: "Market read is unavailable right now." }, { status: 502 });
    return NextResponse.json({ ok: true, cards: r.cards, asOf: r.asOf }, { headers: { "cache-control": "public, max-age=15, stale-while-revalidate=45" } });
  } catch (e) {
    console.error("[market-read]", e);
    return NextResponse.json({ ok: false, message: "Market read is unavailable right now." }, { status: 502 });
  }
}
