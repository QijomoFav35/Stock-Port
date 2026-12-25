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
  let guard: Awaited<ReturnType<typeof runKeeper>> | undefined;
  let failed: string | undefined;
  try {
    guard = await runKeeper();
  } catch (e) {
    // Another pass is running, and it does the Weekend Stop too.
    if (e instanceof KeeperBusyError) return NextResponse.json({ error: "busy", message: e.message }, { status: 409 });
    failed = logAndMask("keeper", e);
  }
  // Weekend Stop rides the same 5-minute cron, one after the other because they share a key. Neither failure stops the other.
  const weekendStop = await runStopKeeper().catch((e) => ({ error: logAndMask("stop-keeper", e) }));
  if (failed !== undefined) return NextResponse.json({ error: "keeper_failed", message: failed, weekendStop }, { status: 500 });
  return NextResponse.json({ ...guard, weekendStop });
}
