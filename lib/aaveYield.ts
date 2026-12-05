/**
 * What Aave V4 pays right now on the Stock Port spoke, from Aave's public API (no key):
 * - stock tokens: Merkl supply rewards paid in USDC ("earn now"), with the date the current campaign ends,
 * - USDC: the borrow rate and the Merkl borrow discounts that cut it.
 * Only rewards that haven't ended count. Cached 5 min per server process.
 */
import { AAVE_API, AAVE_SPOKE } from "@/lib/aave";

export type AaveYield = {
  /** Yearly supply reward per stock symbol (0.03 = 3%) and when it ends (ISO). */
  earn: Record<string, { apy: number; ends?: string }>;
  borrowApy: number;
  /** USDC lenders: base rate paid by borrowers, plus live supply rewards and when they end. */
  usdcSupplyApy: number;
  usdcSupplyReward: number;
  usdcRewardEnds?: string;
  borrowDiscount: number;
  /** Borrow rate after discounts, never below 0. */
  borrowNet: number;
  discountEnds?: string;
  asOf: number;
};

type Reward = { extraApy?: { value: string }; discountApy?: { value: string }; endDate?: string };
type Row = { asset: { underlying: { info: { symbol: string } } }; summary: { supplyApy?: { value: string }; borrowApy: { value: string }; rewards: Reward[] } };

const QUERY = `{ reserves(request:{query:{spoke:{address:"${AAVE_SPOKE}",chainId:8453}}, filter:ALL, orderBy:{assetName:ASC}}){
  asset{ underlying{ info{ symbol } } }
  summary{ supplyApy{ value } borrowApy{ value } rewards{
    ... on MerklSupplyReward { extraApy{ value } endDate }
    ... on MerklBorrowReward { discountApy{ value } endDate }
  } }
} }`;

const CACHE_MS = 300_000;
let cache: { at: number; value: AaveYield } | undefined;

export async function getAaveYield(): Promise<AaveYield> {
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
  const now = Date.now();
  const live = (r: Reward) => !r.endDate || Date.parse(r.endDate) > now;
  const earliest = (rs: Reward[]) => rs.map((r) => r.endDate).filter((d): d is string => !!d).sort()[0];
  const earn: AaveYield["earn"] = {};
  let borrowApy = 0;
  let borrowDiscount = 0;
  let discountEnds: string | undefined;
  let usdcSupplyApy = 0;
  let usdcSupplyReward = 0;
  let usdcRewardEnds: string | undefined;
  for (const r of body.data.reserves) {
    const sym = r.asset.underlying.info.symbol;
    const rewards = (r.summary.rewards ?? []).filter(live);
    if (sym === "USDC") {
      borrowApy = Number(r.summary.borrowApy.value) || 0;
      const disc = rewards.filter((x) => x.discountApy);
      borrowDiscount = disc.reduce((s, x) => s + (Number(x.discountApy!.value) || 0), 0);
      discountEnds = earliest(disc);
      usdcSupplyApy = Number(r.summary.supplyApy?.value) || 0;
      const sup = rewards.filter((x) => x.extraApy);
      usdcSupplyReward = sup.reduce((s, x) => s + (Number(x.extraApy!.value) || 0), 0);
      usdcRewardEnds = earliest(sup);
      continue;
    }
    const sup = rewards.filter((x) => x.extraApy);
    const apy = sup.reduce((s, x) => s + (Number(x.extraApy!.value) || 0), 0);
    if (apy > 0) earn[sym] = { apy, ends: earliest(sup) };
  }
  const value: AaveYield = { earn, borrowApy, borrowDiscount, borrowNet: Math.max(0, borrowApy - borrowDiscount), discountEnds, usdcSupplyApy, usdcSupplyReward, usdcRewardEnds, asOf: now };
  cache = { at: now, value };
  return value;
}
