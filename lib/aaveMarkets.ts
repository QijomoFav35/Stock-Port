/**
 * Live Aave V4 "Coinbase Stocks" Spoke data on Base from Aave's public GraphQL API (no key):
 * collateral factors, USDC borrow APY and USDC left to borrow. Cached 5 min per server process.
 */
import { AAVE_API, AAVE_SPOKE } from "@/lib/aave";

export type AaveMarket = {
  reserveId: string;
  symbol: string;
  token: string;
  collateralFactor: number;
  canBorrow: boolean;
  canUseAsCollateral: boolean;
  borrowable: number;
  borrowApy: number;
};

type Row = {
  onChainId: string;
  canBorrow: boolean;
  canUseAsCollateral: boolean;
  asset: { underlying: { address: string; info: { symbol: string } } };
  settings: { collateralFactor: { value: string } };
  summary: { borrowable: { amount: { value: string } }; borrowApy: { value: string } };
};

const QUERY = `{ reserves(request:{query:{spoke:{address:"${AAVE_SPOKE}",chainId:8453}}, filter:ALL, orderBy:{assetName:ASC}}){
  onChainId canBorrow canUseAsCollateral
  asset{ underlying{ address info{ symbol } } }
  settings{ collateralFactor{ value } }
  summary{ borrowable{ amount{ value } } borrowApy{ value } }
} }`;

const CACHE_MS = 300_000;
let cache: { at: number; value: AaveMarket[] } | undefined;

/** When the cached Aave figures were read (unix ms), for the "as of" line on /markets. */
export const aaveMarketsReadAt = () => cache?.at;

export async function getAaveMarkets(): Promise<AaveMarket[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const res = await fetch(AAVE_API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  const body = (await res.json()) as { data?: { reserves: Row[] }; errors?: { message: string }[] };
  if (!res.ok || !body.data) throw new Error(body.errors?.[0]?.message ?? `Aave API ${res.status}`);
  const value = body.data.reserves.map((r) => ({
    reserveId: r.onChainId,
    symbol: r.asset.underlying.info.symbol,
    token: r.asset.underlying.address,
    collateralFactor: Number(r.settings.collateralFactor.value),
    canBorrow: r.canBorrow,
    canUseAsCollateral: r.canUseAsCollateral,
    borrowable: Number(r.summary.borrowable.amount.value),
    borrowApy: Number(r.summary.borrowApy.value),
  }));
  cache = { at: Date.now(), value };
  return value;
}
