/**
 * Live agent (lib/liveAgent.ts).
 *  GET:  public receipts, what the agent paid for and decided, plus its Spent events onchain.
 *  POST: one run (cron), Authorization: Bearer KEEPER_CRON_SECRET.
 */
import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { liveAgentLog, runLiveAgent } from "@/lib/liveAgent";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  try {
    return NextResponse.json(await liveAgentLog(), { headers: { "cache-control": "public, max-age=30", "access-control-allow-origin": "*" } });
  } catch (e) {
    return NextResponse.json({ error: "failed", message: logAndMask("live-agent", e) }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const secret = process.env.KEEPER_CRON_SECRET || "";
  const got = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(secret);
  if (secret.length < 16 || got.length !== want.length || !timingSafeEqual(got, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runLiveAgent());
}
