/**
 * POST /api/market-read/warm: rebuild the Market read now, so the next visitor gets fresh cards from memory.
 * Optional: the server already does this every 30 seconds (instrumentation.ts). Same auth as the keeper:
 *   Authorization: Bearer $KEEPER_CRON_SECRET
 */
import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/cronAuth";
import { warmMarketRead } from "@/lib/marketRead";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!cronAuthorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();
  const r = await warmMarketRead();
  return NextResponse.json({ ok: !!r, cards: r?.cards.length ?? 0, ms: Date.now() - started });
}
