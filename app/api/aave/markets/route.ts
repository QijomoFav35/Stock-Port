/**
 * GET /api/aave/markets: live collateral factors, USDC borrow APY and USDC left to borrow on the
 * Aave V4 "Coinbase Stocks" Spoke on Base, from Aave's public GraphQL API (no key). Cached 5 min.
 */
import { NextResponse } from "next/server";
import { getAaveMarkets } from "@/lib/aaveMarkets";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const reserves = await getAaveMarkets();
    return NextResponse.json({ reserves }, { headers: { "cache-control": "public, max-age=300, stale-while-revalidate=900" } });
  } catch (e) {
    return NextResponse.json({ error: "aave_api_failed", message: logAndMask("aave", e) }, { status: 502 });
  }
}
