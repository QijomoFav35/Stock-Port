/** Open positions and limit orders of a wallet, as Veranta reports them. Works in the browser and on the server. */
import type { Address } from "viem";
import { MAX_GAIN_PCT, type PerpMarket, type PerpOrder, type PerpPosition } from "@/lib/perps";

export async function book(trader: Address, markets: Pick<PerpMarket, "pair" | "symbol">[]): Promise<{ positions: PerpPosition[]; orders: PerpOrder[] }> {
  const v = await import("veranta-sdk");
  const { positions, limitOrders } = await new v.Veranta({ trader, env: {} }).account.positions(trader);
  const names = new Map(markets.map((m) => [m.pair, m.symbol]));
  return {
    positions: positions.flatMap((p) => {
      const symbol = names.get(p.pairIndex);
      if (!symbol) return [];
      const [entry, lev, side] = [v.positionOpenPrice(p), v.positionLeverage(p), v.positionSide(p)];
      const [tp, sl] = [v.positionTp(p), v.positionSl(p)];
      const top = entry * (1 + (side === "long" ? 1 : -1) * (MAX_GAIN_PCT / 100 / lev));
      return [
        {
          id: `${p.pairIndex}-${p.index}`,
          pair: p.pairIndex,
          index: p.index,
          symbol,
          side,
          margin: v.positionCollateral(p),
          lev,
          entry,
          liq: v.positionLiquidationPrice(p),
          cost: v.positionRolloverFee(p) + v.positionUnrealisedFundingFee(p),
          tp: tp > 0 && Math.abs(tp - top) > entry * 0.02 ? tp : undefined,
          sl: sl > 0 ? sl : undefined,
          openedAt: p.openedAt,
        },
      ];
    }),
    orders: limitOrders.flatMap((o) => {
      const symbol = names.get(o.pairIndex);
      if (!symbol) return [];
      return [{ id: `${o.pairIndex}-${o.index}`, pair: o.pairIndex, index: o.index, symbol, side: v.limitOrderSide(o), margin: v.limitOrderCollateral(o), lev: v.limitOrderLeverage(o), price: v.limitOrderPrice(o) }];
    }),
  };
}
