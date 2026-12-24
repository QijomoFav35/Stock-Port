/** Closed perps trades, read from Veranta's public history. Works in the browser and on the server. */
import { PERP_SYMBOLS, perpTicker, type PerpSide } from "@/lib/perps";

export type PerpTrade = {
  /** Names the trade in links: the transaction that closed it, and Veranta's order number. */
  id: string;
  symbol: string;
  side: PerpSide;
  lev: number;
  margin: number;
  size: number;
  entry: number;
  exit: number;
  /** After Veranta's costs, before the Stock Port fee. */
  pnl: number;
  /** pnl in percent of the margin. */
  roe: number;
  /** Unix seconds. */
  closedAt: number;
  openedAt?: number;
  how: "Closed" | "Take profit" | "Stop loss" | "Liquidated";
  part: boolean;
};
type Raw = {
  timestamp: number;
  type: string;
  open: boolean;
  market: string;
  side: string;
  leverage: number;
  collateral: number;
  positionSize: number;
  openPrice: number;
  closePrice: number | null;
  netPnl: number | null;
  orderId: number;
  orderIdOfOpenTrade: number | null;
  txHash: string;
  isPartialClose?: boolean;
};

export const TRADE_ID = /^(0x[0-9a-f]{64})-(\d{1,12})$/i;
const symbolOf = new Map(PERP_SYMBOLS.map((s) => [`${perpTicker(s)}/USD`, s]));
const how = (t: string): PerpTrade["how"] => (/LIQ/i.test(t) ? "Liquidated" : /TP|TAKE/i.test(t) ? "Take profit" : /SL|STOP/i.test(t) ? "Stop loss" : "Closed");

function parse(rows: Raw[]): PerpTrade[] {
  const opened = new Map(rows.filter((r) => r.open).map((r) => [r.orderId, r.timestamp]));
  return rows.flatMap((r) => {
    const symbol = symbolOf.get(r.market);
    if (r.open || !symbol || r.closePrice == null || r.netPnl == null || !(r.collateral > 0) || !(r.openPrice > 0)) return [];
    // Nobody loses more than the margin.
    const pnl = Math.max(r.netPnl, -r.collateral);
    return [
      {
        id: `${r.txHash}-${r.orderId}`,
        symbol,
        side: r.side === "long" ? ("long" as const) : ("short" as const),
        lev: r.leverage,
        margin: r.collateral,
        size: r.positionSize,
        entry: r.openPrice,
        exit: r.closePrice,
        pnl,
        roe: (pnl / r.collateral) * 100,
        closedAt: r.timestamp,
        openedAt: r.orderIdOfOpenTrade ? opened.get(r.orderIdOfOpenTrade) : undefined,
        how: how(r.type),
        part: r.isPartialClose === true,
      },
    ];
  });
}

/** Newest first. Pages start at 1. */
export async function perpTrades(trader: string, page = 1, limit = 50): Promise<{ trades: PerpTrade[]; pages: number }> {
  const r = await fetch(`https://api.veranta.xyz/v2/history/trade-history/${trader}/${page}/${limit}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!r.ok) throw new Error(`history ${r.status}`);
  const d = (await r.json()) as { trades?: Raw[]; pageCount?: number };
  return { trades: parse(d.trades ?? []), pages: d.pageCount ?? 1 };
}

/** Totals over the trades given. */
export function perpStats(t: PerpTrade[]) {
  const wins = t.filter((x) => x.pnl > 0).length;
  return { pnl: t.reduce((s, x) => s + x.pnl, 0), volume: t.reduce((s, x) => s + x.size, 0), winRate: t.length ? (wins / t.length) * 100 : 0, count: t.length };
}

export const heldFor = (from: number, to: number) => {
  const m = Math.max(1, Math.round((to - from) / 60));
  return m < 60 ? `${m}m` : m < 1_440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1_440)}d ${Math.floor((m % 1_440) / 60)}h`;
};
