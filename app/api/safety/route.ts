/**
 * GET /api/safety?wallet=0x… : the Loan Safety Score for any wallet's Aave V4 stock loan.
 * Public and read-only, for apps, wallets and agents. Computed from the lending pool and Loan Guard reads.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAddress } from "viem";
import { getSafetyScore } from "@/lib/loanSafety";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

const CORS = { "access-control-allow-origin": "*", "cache-control": "no-store" };

export async function GET(req: NextRequest) {
  const w = req.nextUrl.searchParams.get("wallet") ?? "";
  if (!/^0x[a-fA-F0-9]{40}$/.test(w)) {
    return NextResponse.json({ ok: false, error: "bad_request", message: "Use ?wallet=0x…" }, { status: 400, headers: CORS });
  }
  try {
    const score = await getSafetyScore(getAddress(w.toLowerCase()));
    return NextResponse.json({ ok: true, wallet: getAddress(w.toLowerCase()), ...score }, { headers: CORS });
  } catch (e) {
    return NextResponse.json({ ok: false, error: "failed", message: logAndMask("safety", e) }, { status: 502, headers: CORS });
  }
}
