/** GET /api/v1/why: the causes behind today's moves, as on the Insights page, with their sources (paid, lib/paidRoute.ts). */
import { NoAnswer, paidGet, paidOptions } from "@/lib/paidRoute";
import { paidSymbol } from "@/lib/paidInput";
import { getMarketRead } from "@/lib/marketRead";

export const dynamic = "force-dynamic";

async function why(q: URLSearchParams) {
  const one = q.get("stock") ? paidSymbol(q.get("stock")!).replace(/c$/, "") : undefined;
  const r = await getMarketRead();
  const stories = (r?.cards ?? [])
    .filter((c) => c.kind === "market" || c.kind === "why")
    .map((c) => ({ topic: c.kind === "market" ? "market" : c.id.replace("why-", "").toUpperCase(), move: c.tag, headline: c.headline, why: c.line, sources: c.sources ?? [] }))
    .filter((x) => !one || x.topic === one);
  if (!r || !stories.length) throw new NoAnswer(one ? `${one} is not among today's big movers with a known cause.` : "No clear cause has been found yet. Try again in 30 minutes.");
  return { at: new Date(r.asOf).toISOString(), stories, note: "Not financial advice." };
}

export const GET = paidGet("why", why);
export const OPTIONS = paidOptions;
