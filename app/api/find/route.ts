/** GET /api/find → price and latest move of every stock, for the search box. Read from memory, so it never waits. */
import { NextResponse } from "next/server";
import { getDiscover } from "@/lib/discover";

export const dynamic = "force-dynamic";

export async function GET() {
  const list = (await getDiscover()).map(({ symbol, price, d1 }) => ({ symbol, price, d1 }));
  return NextResponse.json({ list }, { headers: { "Cache-Control": "public, max-age=30" } });
}
