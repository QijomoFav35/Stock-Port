import { stockIcon } from "@/lib/stockIcons";
/** Server-side loaders shared by the pages that show tokenized stock data. */
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import { pegHealthToShow } from "@/lib/pegHealth";
import type { PegHealth } from "@/lib/peg";
import type { StockInfo } from "@/components/BasketDesk";

export type StockData = {
  all: TokenizedStock[];
  peg: PegHealth[];
  /** Basket universe keyed by symbol, for the basket desk. */
  stocks: Record<string, StockInfo>;
  pegBy: Record<string, PegHealth>;
  error?: string;
};

/** Coinbase tokenized stock list plus (optionally) onchain peg health for the basket universe. */
export async function loadStockData({ withPeg = true }: { withPeg?: boolean } = {}): Promise<StockData> {
  let all: TokenizedStock[] = [];
  let peg: PegHealth[] = [];
  let error: string | undefined;
  try {
    all = await listTokenizedStocks();
    if (withPeg) {
      const universe = all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
      peg = await pegHealthToShow(universe);
    }
  } catch (e) {
    error = (e as Error).message;
  }
  const bySymbol = new Map(all.map((t) => [t.symbol, t]));
  const pegBy = Object.fromEntries(peg.map((p) => [p.symbol, p]));
  const stocks: Record<string, StockInfo> = {};
  for (const sym of UNIVERSE) {
    const t = bySymbol.get(sym);
    // Some tokens have no nav_price in the Coinbase list; fall back to the onchain feed, then the pool price.
    const nav = t?.nav_price || pegBy[sym]?.refPrice || pegBy[sym]?.poolPrice || undefined;
    if (t) stocks[sym] = { symbol: sym, name: t.name, icon: stockIcon(sym), nav, address: t.contract_address, decimals: t.decimals };
  }
  return { all, peg, stocks, pegBy, error };
}
