/** GET /api/perps: the stock perps markets. */
import { NextResponse } from "next/server";
import { getPerpMarkets } from "@/lib/perpMarkets";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ markets: await getPerpMarkets() }, { headers: { "cache-control": "public, max-age=5, stale-while-revalidate=10" } });
  } catch (e) {
    return NextResponse.json({ error: "perps_unavailable", message: logAndMask("perps", e) }, { status: 502 });
  }
}
