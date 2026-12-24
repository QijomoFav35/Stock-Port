/**
 * WeekendStop (contracts/WeekendStopV2.sol, or WeekendStop.sol while the V2 address is not set): over the weekend, sells just enough of your stock collateral to repay
 * part of your loan when the onchain price says Monday's open would put it in danger. No USDC reserve needed.
 * NEXT_PUBLIC_WEEKEND_STOP_V2_ADDRESS is the current contract. Keep NEXT_PUBLIC_WEEKEND_STOP_ADDRESS set too: stops
 * made on the first contract stay there, and the keeper keeps watching them until their owner moves or turns them off. Health values use 1e18 = 1.00.
 */
import { erc20Abi, getAddress, isAddress, zeroAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { STOCK_RESERVES, V1_RESERVES } from "@/lib/aave";

const rawV1 = process.env.NEXT_PUBLIC_WEEKEND_STOP_ADDRESS ?? "";
const rawV2 = process.env.NEXT_PUBLIC_WEEKEND_STOP_V2_ADDRESS ?? "";
const V1: Address | undefined = isAddress(rawV1) ? getAddress(rawV1) : undefined;
const V2: Address | undefined = isAddress(rawV2) ? getAddress(rawV2) : undefined;
/** Where new stops go. */
export const WEEKEND_STOP: Address | undefined = V2 ?? V1;
/** The first contract, only while a newer one is in use. */
export const OLD_WEEKEND_STOP: Address | undefined = V2 && V1 !== V2 ? V1 : undefined;
/** Every Weekend Stop contract that can still hold someone's stop, newest first. */
export const WEEKEND_STOPS: Address[] = [WEEKEND_STOP, OLD_WEEKEND_STOP].filter((a): a is Address => !!a);
/** Stocks Weekend Stop takes. */
export const STOP_RESERVES = V2 ? STOCK_RESERVES : V1_RESERVES;

/** Defaults: fire when health at the pool price drops under 1.4, restore 1.8, sell within 2% of the pool price. */
export const STOP_DEFAULTS = { floor: 1.4, target: 1.8, slippageBps: 200 } as const;
export const STOP_FLOORS = [1.3, 1.4, 1.5, 1.6] as const;

export const weekendStopAbi = [
  {
    type: "function",
    name: "setStop",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "stock" },
      { type: "uint256", name: "floor" },
      { type: "uint256", name: "target" },
      { type: "uint256", name: "slippageBps" },
    ],
    outputs: [],
  },
  { type: "function", name: "clearStop", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "stop", stateMutability: "nonpayable", inputs: [{ type: "address", name: "user" }], outputs: [{ type: "uint256", name: "repaid" }] },
  {
    type: "function",
    name: "stops",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [
      { type: "address", name: "stock" },
      { type: "address", name: "pool" },
      { type: "address", name: "feed" },
      { type: "uint32", name: "reserveId" },
      { type: "int24", name: "tickSpacing" },
      { type: "uint64", name: "floor" },
      { type: "uint64", name: "target" },
      { type: "uint16", name: "slippageBps" },
      { type: "uint64", name: "lastStep" },
    ],
  },
  {
    type: "function",
    name: "preview",
    stateMutability: "view",
    inputs: [{ type: "address", name: "user" }],
    outputs: [
      { type: "bool", name: "ready" },
      { type: "uint256", name: "projected" },
      { type: "uint256", name: "health" },
      { type: "uint256", name: "sellUsd8" },
      { type: "uint256", name: "twap8" },
      { type: "uint256", name: "nav8" },
    ],
  },
  { type: "function", name: "userCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "users", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "address" }] },
  {
    type: "event",
    name: "Stopped",
    inputs: [
      { type: "address", name: "user", indexed: true },
      { type: "address", name: "caller", indexed: true },
      { type: "address", name: "stock", indexed: true },
      { type: "uint256", name: "stockSold", indexed: false },
      { type: "uint256", name: "repaid", indexed: false },
      { type: "uint256", name: "projectedBefore", indexed: false },
      { type: "uint256", name: "healthBefore", indexed: false },
      { type: "uint256", name: "healthAfter", indexed: false },
    ],
  },
] as const;

/** Aave Taker withdraw allowance: lets WeekendStop withdraw up to `amount` of one stock from your position. */
export const takerWithdrawAbi = [
  {
    type: "function",
    name: "approveWithdraw",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "spoke" },
      { type: "uint256", name: "reserveId" },
      { type: "address", name: "spender" },
      { type: "uint256", name: "amount" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "withdrawAllowance",
    stateMutability: "view",
    inputs: [
      { type: "address", name: "spoke" },
      { type: "uint256", name: "reserveId" },
      { type: "address", name: "owner" },
      { type: "address", name: "spender" },
    ],
    outputs: [{ type: "uint256" }],
  },
] as const;

/**
 * App rule on top of the contract's 1,000 USDC floor: a Weekend Stop is only offered, and only fired by our keeper,
 * on a stock whose pool holds at least this much USDC, so faking its 30-minute price would cost far more than
 * one stop step could earn (each step sells at most 2% of the pool).
 */
export const MIN_STOP_POOL_USDC = 50_000_000_000n; // $50,000

const poolAbi = [
  { type: "function", name: "deepestSpacing", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "int24" }] },
  { type: "function", name: "CL_FACTORY", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  {
    type: "function",
    name: "getPool",
    stateMutability: "view",
    inputs: [{ type: "address" }, { type: "address" }, { type: "int24" }],
    outputs: [{ type: "address" }],
  },
] as const;

/** USDC held by a pool (raw, 6 decimals). */
export const poolUsdc = (pool: Address) => publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [pool] });

/** USDC in the pool Weekend Stop would use for `stock` (the same deepest pool its setStop picks). 0n if none. */
export async function stopPoolUsdc(stock: Address): Promise<bigint> {
  if (!WEEKEND_STOP) return 0n;
  const [spacing, factory] = await Promise.all([
    publicClient.readContract({ address: WEEKEND_STOP, abi: poolAbi, functionName: "deepestSpacing", args: [stock] }),
    publicClient.readContract({ address: WEEKEND_STOP, abi: poolAbi, functionName: "CL_FACTORY" }),
  ]);
  const pool = await publicClient.readContract({ address: factory, abi: poolAbi, functionName: "getPool", args: [stock, USDC_BASE, spacing] });
  return pool === zeroAddress ? 0n : poolUsdc(pool);
}
