/**
 * GET /api/thesis?symbol=NVDAc -> { quote, thesis }: the live price and the bull and bear case of one stock, from memory.
 * GET /api/thesis               -> { list }: the sources behind every case, for the docs.
 */
import { NextResponse, type NextRequest } from "next/server";
import { UNIVERSE } from "@/lib/baskets";
import { companyName, quote } from "@/lib/insights";
import { getThesis, view } from "@/lib/thesis";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "public, max-age=10, stale-while-revalidate=30" };

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("symbol");
  if (!raw) {
    const all = await Promise.all(UNIVERSE.map((s) => getThesis(s)));
    return NextResponse.json({ list: all.flatMap((t) => (t ? [{ symbol: t.symbol, name: companyName(t.symbol), sources: t.sources }] : [])) }, { headers });
  }
  const symbol = UNIVERSE.find((s) => s.toLowerCase() === raw.toLowerCase());
  if (!symbol) return NextResponse.json({ error: "unknown_symbol" }, { status: 404 });
  const [q, t] = await Promise.all([quote(symbol).catch(() => undefined), getThesis(symbol)]);
  return NextResponse.json({ quote: q, thesis: t && view(t) }, { headers });
}
