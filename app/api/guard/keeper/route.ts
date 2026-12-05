/**
 * POST /api/guard/keeper: one keeper pass over every Loan Guard position.
 * Call it every few minutes from a Render Cron Job (or any scheduler) with
 *   Authorization: Bearer $KEEPER_CRON_SECRET
 */
import { NextResponse, type NextRequest } from "next/server";
import { KeeperBusyError, runKeeper } from "@/lib/guardKeeper";
import { logAndMask } from "@/lib/safeError";
import { cronAuthorized } from "@/lib/cronAuth";
import { getUsage } from "@/lib/usage";
import { runStopKeeper } from "@/lib/stopKeeper";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!cronAuthorized(req.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // Keep the public /stats scan warm, so visitors never wait for the first pass.
  getUsage().catch(() => {});
  try {
    const guard = await runKeeper();
    // Weekend Stop rides the same 5-minute cron; its failure never hides the guard result.
    const weekendStop = await runStopKeeper().catch((e) => ({ error: logAndMask("stop-keeper", e) }));
    return NextResponse.json({ ...guard, weekendStop });
  } catch (e) {
    if (e instanceof KeeperBusyError) return NextResponse.json({ error: "busy", message: e.message }, { status: 409 });
    return NextResponse.json({ error: "keeper_failed", message: logAndMask("keeper", e) }, { status: 500 });
  }
}
