/**
 * Direct Aerodrome Slipstream (concentrated liquidity) swaps: USDC → tokenized stock. No API key.
 * Uses Aerodrome's Slipstream swap router (the one Circla integrates). 0x is the fallback route and
 * can reach pools on other Aerodrome factories too.
 *
 * Safety: the minimum output comes from the Coinbase Chainlink feed for that stock (published in
 * docs.base.org/specifications/b20/tokenized-stocks-on-base), not from the pool, so a thin or moved
 * pool can't fill far from the reference price. Pools come from the router's own factory.
 */
import { decodeFunctionData, encodeFunctionData, getAddress, toFunctionSelector, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { getNavFeeds } from "@/lib/tokenizedStocks";

/**
 * Aerodrome Slipstream V3 swap router (factory 0x9CB2…7a76, live since Oct 2026). The stock/USDC
 * liquidity moved to this factory's pools, 5 to 50 times deeper than the older one (scan 2026-12-05).
 * Pinned on purpose, no env override, so a stale setting can't send buys to the drained pools.
 */
export const AERODROME_ROUTER: Address = getAddress("0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418");
/**
 * Chainlink feed per stock (docs.base.org/specifications/b20/tokenized-stocks-on-base).
 * Pools are NOT hard-coded: Aerodrome has more than one CL factory on Base and a router only
 * swaps through pools of its own factory. We ask the router for its factory, then pick the
 * USDC pool with the most USDC across that factory's tick spacings.
 */
export const STOCK_FEEDS: Record<string, Address> = {
  NVDAc: "0x04689a41629776563E6822F76f2e57D148d28513",
  GOOGLc: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2",
  METAc: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D",
  AAPLc: "0x787f13dEa48Db0897CbCDD985de77809D837F988",
  MSFTc: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c",
  TSLAc: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4",
  AMZNc: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295",
  SPCXc: "0x6A634B235903C4ad6376892180d6fF8612e3Fa68",
  ANTc: "0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA",
  MSTRc: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a",
  CRCLc: "0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33",
  SNDKc: "0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA",
};

/** Feed for a stock: the pinned address above, else the one the Tokenized Stocks API lists. */
export async function feedFor(symbol: string, token: Address): Promise<Address | undefined> {
  return STOCK_FEEDS[symbol] ?? (await getNavFeeds().catch(() => undefined))?.get(token.toLowerCase());
}

/** Skip pools thinner than this (USDC, 6 decimals). The Chainlink floor on min-out still protects every buy. */
const MIN_POOL_USDC = 1_000n * 10n ** 6n;
const FALLBACK_TICK_SPACINGS = [1, 10, 50, 100, 200, 2000];

const routerFactoryAbi = [
  { type: "function", name: "factory", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;
const balanceAbi = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;
const factoryAbi = [
  {
    type: "function",
    name: "tickSpacings",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "int24[]" }],
  },
  {
    type: "function",
    name: "getPool",
    stateMutability: "view",
    inputs: [{ type: "address" }, { type: "address" }, { type: "int24" }],
    outputs: [{ type: "address" }],
  },
] as const;
const feedAbi = [
  {
    type: "function",
    name: "latestRoundData",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { type: "uint80", name: "roundId" },
      { type: "int256", name: "answer" },
      { type: "uint256", name: "startedAt" },
      { type: "uint256", name: "updatedAt" },
      { type: "uint80", name: "answeredInRound" },
    ],
  },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;
export const slipstreamRouterAbi = [
  {
    type: "function",
    name: "exactInputSingle",
    stateMutability: "payable",
    inputs: [
      {
        type: "tuple",
        name: "params",
        components: [
          { type: "address", name: "tokenIn" },
          { type: "address", name: "tokenOut" },
          { type: "int24", name: "tickSpacing" },
          { type: "address", name: "recipient" },
          { type: "uint256", name: "deadline" },
          { type: "uint256", name: "amountIn" },
          { type: "uint256", name: "amountOutMinimum" },
          { type: "uint160", name: "sqrtPriceLimitX96" },
        ],
      },
    ],
    outputs: [{ type: "uint256", name: "amountOut" }],
  },
] as const;

export const routerMulticallAbi = [
  {
    type: "function",
    name: "multicall",
    stateMutability: "payable",
    inputs: [{ type: "bytes[]", name: "data" }],
    outputs: [{ type: "bytes[]", name: "results" }],
  },
] as const;

/** Several router calls in one tx (the router runs each with the caller as msg.sender). */
export function routerMulticall(datas: Hex[]): { to: Address; data: Hex; value: Hex } {
  if (datas.length === 1) return { to: AERODROME_ROUTER, data: datas[0], value: "0x0" };
  return { to: AERODROME_ROUTER, data: encodeFunctionData({ abi: routerMulticallAbi, functionName: "multicall", args: [datas] }), value: "0x0" };
}

/** The exactInputSingle params inside a router call: one swap, or every swap of a multicall. */
export function decodeRouterSwaps(data: Hex) {
  const sel = data.slice(0, 10).toLowerCase();
  const inner: readonly Hex[] =
    sel === toFunctionSelector(routerMulticallAbi[0]).toLowerCase()
      ? decodeFunctionData({ abi: routerMulticallAbi, data }).args[0]
      : [data];
  return inner.map((d) => {
    const { functionName, args } = decodeFunctionData({ abi: slipstreamRouterAbi, data: d });
    if (functionName !== "exactInputSingle") throw new Error("unexpected router function");
    return args[0];
  });
}

export type AerodromeLeg = {
  symbol: string;
  token: Address;
  usdcIn: bigint;
  minOut: bigint;
  refPrice: number;
  feedUpdatedAt: number;
  call: { to: Address; data: Hex; value: Hex };
};

/** Builds one exactInputSingle per leg. Throws if any leg has no verified pool or a bad feed. */
export async function buildAerodromeBuys(p: {
  legs: { symbol: string; token: Address; decimals: number; usdcIn: bigint }[];
  recipient: Address;
  slippageBps: number;
}): Promise<AerodromeLeg[]> {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  return Promise.all(
    p.legs.map(async (leg) => {
      const feed = await feedFor(leg.symbol, leg.token);
      if (!feed) throw new Error(`No price feed configured for ${leg.symbol}`);
      const [best, round, feedDecimals] = await Promise.all([
        findDeepestPool(leg.token),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: "latestRoundData" }),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: "decimals" }),
      ]);
      if (!best) throw new Error(`${leg.symbol}: no Aerodrome USDC pool with enough liquidity`);
      const tickSpacing = best.tickSpacing;
      const answer = round[1];
      if (answer <= 0n) throw new Error(`${leg.symbol}: price feed returned no price`);
      if (Date.now() / 1000 - Number(round[3]) > 4 * 86_400) throw new Error(`${leg.symbol}: price feed is out of date, try again later`);

      // tokens out = usdcIn / price. USDC has 6 decimals; the feed has `feedDecimals`; the stock `leg.decimals`.
      // Feeds report price per token, so the B20 multiplier is NOT applied again (same as Glacier).
      const expected = (leg.usdcIn * 10n ** BigInt(leg.decimals + feedDecimals)) / (answer * 10n ** 6n);
      const minOut = (expected * BigInt(10_000 - p.slippageBps)) / 10_000n;

      const data = encodeFunctionData({
        abi: slipstreamRouterAbi,
        functionName: "exactInputSingle",
        args: [
          {
            tokenIn: USDC_BASE,
            tokenOut: leg.token,
            tickSpacing,
            recipient: p.recipient,
            deadline,
            amountIn: leg.usdcIn,
            amountOutMinimum: minOut,
            sqrtPriceLimitX96: 0n,
          },
        ],
      });
      return {
        symbol: leg.symbol,
        token: leg.token,
        usdcIn: leg.usdcIn,
        minOut,
        refPrice: Number(answer) / 10 ** feedDecimals,
        feedUpdatedAt: Number(round[3]),
        call: { to: AERODROME_ROUTER, data, value: "0x0" as Hex },
      };
    }),
  );
}

export type AerodromeSell = {
  symbol: string;
  token: Address;
  amountIn: bigint;
  /** Minimum USDC out (6 decimals), floored at the Chainlink price minus slippage. */
  minUsdc: bigint;
  call: { to: Address; data: Hex; value: Hex };
};

/** One exactInputSingle per leg selling the stock for USDC. Throws if a leg has no pool on our router or no feed. */
export async function buildAerodromeSells(p: {
  legs: { symbol: string; token: Address; decimals: number; amountIn: bigint }[];
  recipient: Address;
  slippageBps: number;
}): Promise<AerodromeSell[]> {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  return Promise.all(
    p.legs.map(async (leg) => {
      const feed = await feedFor(leg.symbol, leg.token);
      if (!feed) throw new Error(`No price feed for ${leg.symbol}`);
      const [best, round, feedDecimals] = await Promise.all([
        findDeepestPool(leg.token),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: "latestRoundData" }),
        publicClient.readContract({ address: feed, abi: feedAbi, functionName: "decimals" }),
      ]);
      if (!best) throw new Error(`${leg.symbol}: no Aerodrome USDC pool with enough liquidity`);
      const answer = round[1];
      if (answer <= 0n) throw new Error(`${leg.symbol}: price feed returned no price`);
      // A stale reference price would set a wrong floor for the sale; refuse rather than guess.
      if (Date.now() / 1000 - Number(round[3]) > 4 * 86_400) throw new Error(`${leg.symbol}: price feed is out of date, try again later`);
      // USDC out = amountIn * price. Stock has `decimals`, feed `feedDecimals`, USDC 6.
      const expected = (leg.amountIn * answer * 10n ** 6n) / 10n ** BigInt(leg.decimals + feedDecimals);
      const minUsdc = (expected * BigInt(10_000 - p.slippageBps)) / 10_000n;
      const data = encodeFunctionData({
        abi: slipstreamRouterAbi,
        functionName: "exactInputSingle",
        args: [
          {
            tokenIn: leg.token,
            tokenOut: USDC_BASE,
            tickSpacing: best.tickSpacing,
            recipient: p.recipient,
            deadline,
            amountIn: leg.amountIn,
            amountOutMinimum: minUsdc,
            sqrtPriceLimitX96: 0n,
          },
        ],
      });
      return { symbol: leg.symbol, token: leg.token, amountIn: leg.amountIn, minUsdc, call: { to: AERODROME_ROUTER, data, value: "0x0" as Hex } };
    }),
  );
}

/** Chainlink price for a stock (USD per token, as a float) or undefined. */
export async function feedPrice(symbol: string, token: Address): Promise<number | undefined> {
  const feed = await feedFor(symbol, token);
  if (!feed) return undefined;
  const [round, dec] = await Promise.all([
    publicClient.readContract({ address: feed, abi: feedAbi, functionName: "latestRoundData" }),
    publicClient.readContract({ address: feed, abi: feedAbi, functionName: "decimals" }),
  ]);
  return round[1] > 0n ? Number(round[1]) / 10 ** dec : undefined;
}

let factoryPromise: Promise<Address> | undefined;
/** The CL factory this router swaps through (read on chain, cached per server process). */
export function routerFactory(): Promise<Address> {
  factoryPromise ??= publicClient
    .readContract({ address: AERODROME_ROUTER, abi: routerFactoryAbi, functionName: "factory" })
    .catch((e) => {
      factoryPromise = undefined;
      throw e;
    });
  return factoryPromise;
}

type PoolPick = { pool: Address; tickSpacing: number; usdc: bigint };
const poolCache = new Map<string, { at: number; pick: PoolPick }>();
const POOL_TTL_MS = 10 * 60_000;

/** The router-compatible USDC/stock pool holding the most USDC, or undefined if none is deep enough. Cached 10 min. */
export async function findDeepestPool(token: Address): Promise<PoolPick | undefined> {
  const key = token.toLowerCase();
  const hit = poolCache.get(key);
  if (hit && Date.now() - hit.at < POOL_TTL_MS) return hit.pick;
  const pick = await scanPools(token);
  if (pick) poolCache.set(key, { at: Date.now(), pick });
  return pick;
}

/** Every USDC pool our router's factory has for a stock, whatever its depth (for /stats, which must see all of them). */
export async function allPools(token: Address): Promise<Address[]> {
  const factory = await routerFactory();
  const spacings = await publicClient
    .readContract({ address: factory, abi: factoryAbi, functionName: "tickSpacings" })
    .then((t) => t.map(Number))
    .catch(() => FALLBACK_TICK_SPACINGS);
  const found = await Promise.all(
    spacings.map((tickSpacing) =>
      publicClient.readContract({ address: factory, abi: factoryAbi, functionName: "getPool", args: [USDC_BASE, token, tickSpacing] }).catch(() => undefined),
    ),
  );
  return found.filter((p): p is Address => !!p && !/^0x0{40}$/i.test(p)).map((p) => getAddress(p));
}

async function scanPools(token: Address): Promise<PoolPick | undefined> {
  const factory = await routerFactory();
  const spacings = await publicClient
    .readContract({ address: factory, abi: factoryAbi, functionName: "tickSpacings" })
    .then((t) => t.map(Number).filter((x) => x <= 200))
    .catch(() => FALLBACK_TICK_SPACINGS);
  const found = await Promise.all(
    spacings.map(async (tickSpacing) => {
      const pool = await publicClient.readContract({
        address: factory,
        abi: factoryAbi,
        functionName: "getPool",
        args: [USDC_BASE, token, tickSpacing],
      });
      if (/^0x0{40}$/i.test(pool)) return undefined;
      const usdc = await publicClient.readContract({ address: USDC_BASE, abi: balanceAbi, functionName: "balanceOf", args: [pool] });
      return { pool: getAddress(pool), tickSpacing, usdc };
    }),
  );
  const pools = found.filter((p): p is NonNullable<typeof p> => !!p && p.usdc >= MIN_POOL_USDC);
  return pools.sort((a, b) => (b.usdc > a.usdc ? 1 : b.usdc < a.usdc ? -1 : 0))[0];
}
