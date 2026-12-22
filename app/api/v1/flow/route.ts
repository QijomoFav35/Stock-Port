/** GET /api/v1/flow?stock=NVDAc: net money in and out of each stock's main pool (paid, lib/paidRoute.ts). */
import { NoAnswer, paidGet, paidOptions } from "@/lib/paidRoute";
import { paidSymbol } from "@/lib/paidInput";
import { UNIVERSE } from "@/lib/baskets";
import { stockFlow } from "@/lib/poolFlow";

export const dynamic = "force-dynamic";

async function flow(q: URLSearchParams) {
  const one = q.get("stock");
  const stocks = (one ? [paidSymbol(one)] : [...UNIVERSE])
    .flatMap((symbol) => {
      const d = stockFlow(symbol);
      if (!d) return [];
      const h = stockFlow(symbol, 4);
      const r = Math.round;
      return [{ symbol, netUsd24h: r(d.buyUsd - d.sellUsd), buyUsd24h: r(d.buyUsd), sellUsd24h: r(d.sellUsd), netUsd4h: h ? r(h.buyUsd - h.sellUsd) : 0, largeNetUsd24h: r(d.largeBuyUsd - d.largeSellUsd), largeBuys: d.largeBuys, largeSells: d.largeSells, trades24h: d.trades }];
    })
    .sort((a, b) => b.netUsd24h - a.netUsd24h);
  if (!stocks.length) throw new NoAnswer("The last 24 hours of trades are still being read. Try again in 2 minutes.");
  return { at: new Date().toISOString(), stocks };
}

export const GET = paidGet("flow", flow);
export const OPTIONS = paidOptions;
