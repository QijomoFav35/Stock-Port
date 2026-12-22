/** GET /api/brief: the Monday gap brief, a paid answer for AI agents (lib/paidRoute.ts). */
import { NoAnswer, paidGet, paidOptions } from "@/lib/paidRoute";
import { paidSymbol } from "@/lib/paidInput";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { UNIVERSE } from "@/lib/baskets";
import { getPegHealth } from "@/lib/pegHealth";
import { marketNow } from "@/lib/marketSession";

export const dynamic = "force-dynamic";

async function brief(q: URLSearchParams) {
  const one = q.get("stock") ? paidSymbol(q.get("stock")!) : undefined;
  const all = await listTokenizedStocks();
  const peg = await getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)));
  const now = Date.now();
  const rows = peg
    .filter((p) => p.spreadPct !== undefined)
    .sort((a, b) => Math.abs(b.spreadPct!) - Math.abs(a.spreadPct!))
    .map((p) => ({ symbol: p.symbol, pool: p.poolPrice, nav: p.refPrice, gapPct: Number(p.spreadPct!.toFixed(2)), status: p.status, poolUsdc: p.poolUsdc }));
  if (!rows.length) throw new NoAnswer("Pool prices can't be read right now.");
  const top = rows[0];
  return {
    at: new Date(now).toISOString(),
    ...marketNow(now),
    headline: `${top.symbol} has the widest gap: pool ${top.gapPct > 0 ? "above" : "below"} NAV by ${Math.abs(top.gapPct)}%. ${rows.filter((r) => Math.abs(r.gapPct) >= 1).length} of ${rows.length} stocks are 1% or more off NAV.`,
    stocks: one ? rows.filter((r) => r.symbol === one) : rows,
  };
}

export const GET = paidGet("brief", brief);
export const OPTIONS = paidOptions;
