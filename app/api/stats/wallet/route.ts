/** GET /api/stats/wallet?address=0x…: one wallet's own Stock Port txs (Builder Code verified), for the Dashboard. */
import { NextResponse, type NextRequest } from "next/server";
import { getAddress, isAddress } from "viem";
import { getWalletActivity } from "@/lib/usage";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const a = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(a)) return NextResponse.json({ error: "bad_address" }, { status: 400 });
  try {
    return NextResponse.json(await getWalletActivity(getAddress(a)), { headers: { "cache-control": "private, max-age=20" } });
  } catch (e) {
    return NextResponse.json({ error: "activity_failed", message: logAndMask("wallet-activity", e) }, { status: 502 });
  }
}
