/**
 * POST /api/stats/report { hashes: string[] }: the app reports its own confirmed txs. Nothing is taken on trust:
 * each hash is read from Base and counted only if it succeeded, carries the Stock Port Builder Code and touched a
 * Stock Port contract or tokenized stock (the same rules as the background scan in lib/usage.ts).
 */
import { NextResponse, type NextRequest } from "next/server";
import { type Hex } from "viem";
import { verifyReported } from "@/lib/usage";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let hashes: Hex[] = [];
  try {
    const body = (await readJson(req)) as { hashes?: unknown };
    if (Array.isArray(body.hashes)) {
      hashes = body.hashes.filter((h): h is Hex => typeof h === "string" && /^0x[0-9a-fA-F]{64}$/.test(h)).slice(0, 10);
    }
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  if (!hashes.length) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    return NextResponse.json({ added: await verifyReported(hashes) });
  } catch (e) {
    return NextResponse.json({ error: "report_failed", message: logAndMask("stats-report", e) }, { status: 502 });
  }
}
