/**
 * WeekendStop (contracts/WeekendStop.sol): over the weekend, sells just enough of your stock collateral to repay
 * part of your loan when the onchain price says Monday's open would put it in danger. No USDC reserve needed.
 * Set NEXT_PUBLIC_WEEKEND_STOP_ADDRESS after deploying. Health values use 1e18 = 1.00.
 */
import { getAddress, isAddress, type Address } from "viem";

const raw = process.env.NEXT_PUBLIC_WEEKEND_STOP_ADDRESS ?? "";
export const WEEKEND_STOP: Address | undefined = isAddress(raw) ? getAddress(raw) : undefined;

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
