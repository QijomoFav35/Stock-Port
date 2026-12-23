/** GET /api/market-read/status: what the insight engine did and what it is missing, in plain words. Only while developing. */
import { NextResponse } from "next/server";
import { notes } from "@/lib/insightLog";
import { getMarketRead } from "@/lib/marketRead";
import { stockFlow } from "@/lib/poolFlow";
import { hasThesis } from "@/lib/thesis";
import { UNIVERSE } from "@/lib/baskets";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") return new NextResponse("Not found", { status: 404 });
  const has = (k: string) => (process.env[k] ? "found" : "MISSING");
  const cards = (await getMarketRead().catch(() => undefined))?.cards.map((c) => c.id) ?? [];
  const body = [
    `Running for ${Math.round(process.uptime() / 60)} min`,
    `Tavily key: ${has("TAVILY_API_KEY")}`,
    `Gemini key: ${has("GEMINI_API_KEY")}`,
    `Groq key: ${has("GROQ_API_KEY")}`,
    `Trades on Base: ${UNIVERSE.some((s) => stockFlow(s)) ? "read" : "still reading (about 2 minutes the first time)"}`,
    `Cards ready: ${cards.join(", ") || "none yet"}`,
    `Bull and bear cases ready: ${UNIVERSE.filter(hasThesis).join(", ") || "none yet (they start after about 3 minutes, one stock at a time)"}`,
    "",
    "Latest steps:",
    ...(notes().length ? notes() : ["nothing yet"]),
  ].join("\n");
  return new NextResponse(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
