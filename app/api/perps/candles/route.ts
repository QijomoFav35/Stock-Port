/** GET /api/perps/candles?stock=NVDAc&interval=60: candles for the perps chart. */
import { NextResponse } from "next/server";
import { REACH, chartCandles, type Interval } from "@/lib/perpMarkets";
import { PERP_SYMBOLS } from "@/lib/perps";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const symbol = PERP_SYMBOLS.find((s) => s === q.get("stock"));
  const interval = q.get("interval") ?? "";
  if (!symbol || !Object.hasOwn(REACH, interval)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    return NextResponse.json({ candles: await chartCandles(symbol, interval as Interval) }, { headers: { "cache-control": "public, max-age=15" } });
  } catch (e) {
    return NextResponse.json({ error: "chart_unavailable", message: logAndMask("perps chart", e) }, { status: 502 });
  }
}
