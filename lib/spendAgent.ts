/**
 * Spend Agent (contracts/SpendAgent.sol): pay with your stocks without selling them.
 *
 * The agent borrows the exact USDC a payment needs against the user's stocks on Aave V4 and pays an approved
 * payee in the same tx, inside the user's onchain rules. It borrows through Aave's own Taker position manager,
 * so Aave caps the total with a borrow allowance the user sets (lock 1), and the contract checks the user's
 * rules on every payment (lock 2: health floor, per-payment and daily limits, payee list).
 *
 * Set NEXT_PUBLIC_SPEND_AGENT_ADDRESS after deploying. Client-safe: constants and ABIs only.
 */
import { getAddress, isAddress, type Address } from "viem";

const raw = process.env.NEXT_PUBLIC_SPEND_AGENT_ADDRESS ?? "";
export const SPEND_AGENT: Address | undefined = isAddress(raw) ? getAddress(raw) : undefined;
/** Block the Spend Agent was deployed in, so the payment log only scans from there. */
export const SPEND_AGENT_FROM_BLOCK = BigInt(process.env.NEXT_PUBLIC_SPEND_AGENT_FROM_BLOCK || "0");

/** Aave V4 Taker position manager on Base (bgd-labs aave-address-book, AaveV4BasePositionManagers). */
export const TAKER = getAddress("0x8481204E528735aF2F3391AD98f36E757A56D695");

/** Presets for the rules form. Health numbers: 1.6 = health 1.60. Money in dollars. */
export type SpendPreset = { id: string; name: string; minHealth: number; maxPerPay: number; dailyCap: number; allowance: number };
export const SPEND_PRESETS: SpendPreset[] = [
  { id: "careful", name: "Careful", minHealth: 2, maxPerPay: 5, dailyCap: 10, allowance: 50 },
  { id: "everyday", name: "Everyday", minHealth: 1.7, maxPerPay: 20, dailyCap: 50, allowance: 200 },
  { id: "busy", name: "Busy agent", minHealth: 1.5, maxPerPay: 50, dailyCap: 200, allowance: 500 },
];

export const spendAgentAbi = [
  {
    type: "function",
    name: "setRules",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "agent" },
      { type: "bool", name: "on" },
      { type: "uint64", name: "minHealth" },
      { type: "uint64", name: "maxPerPay" },
      { type: "uint64", name: "dailyCap" },
    ],
    outputs: [],
  },
  { type: "function", name: "stop", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "setPayee", stateMutability: "nonpayable", inputs: [{ type: "address", name: "payee" }, { type: "bool", name: "allowed" }], outputs: [] },
  {
    type: "function",
    name: "spend",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "user" },
      { type: "address", name: "payee" },
      { type: "uint256", name: "amount" },
      { type: "bytes32", name: "memo" },
    ],
    outputs: [{ type: "uint256", name: "healthAfter" }],
  },
  {
    type: "function",
    name: "rules",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [
      { type: "address", name: "agent" },
      { type: "bool", name: "on" },
      { type: "uint64", name: "minHealth" },
      { type: "uint64", name: "maxPerPay" },
      { type: "uint64", name: "dailyCap" },
      { type: "uint64", name: "spentToday" },
      { type: "uint32", name: "day" },
    ],
  },
  { type: "function", name: "isPayee", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "payees", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "address[]" }] },
  { type: "function", name: "minHealthNow", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "roomToday", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "ready",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [
      { type: "bool", name: "takerActive" },
      { type: "bool", name: "takerRegistered" },
      { type: "bool", name: "userApproved" },
      { type: "uint256", name: "allowance" },
    ],
  },
  { type: "function", name: "payCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "event",
    name: "Spent",
    inputs: [
      { type: "address", name: "user", indexed: true },
      { type: "address", name: "agent", indexed: true },
      { type: "address", name: "payee", indexed: true },
      { type: "uint256", name: "amount", indexed: false },
      { type: "uint256", name: "healthBefore", indexed: false },
      { type: "uint256", name: "healthAfter", indexed: false },
      { type: "bytes32", name: "memo", indexed: false },
    ],
  },
] as const;

export const takerAbi = [
  {
    type: "function",
    name: "approveBorrow",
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
    name: "borrowAllowance",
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

/** Memo text (what the payment was for) packed into bytes32, cut to 31 bytes. */
export function memoToBytes32(text: string): `0x${string}` {
  const bytes = new TextEncoder().encode(text.slice(0, 64)).slice(0, 31);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").padEnd(64, "0")}`;
}
export function bytes32ToMemo(hex: string): string {
  const clean = hex.replace(/^0x/, "").replace(/(00)+$/, "");
  const bytes = new Uint8Array((clean.match(/../g) ?? []).map((h) => parseInt(h, 16)));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return "";
  }
}

/** Health after stocks fall `dropPct`% (debt is in USDC, so it stays the same). */
export const healthAfterDrop = (health: number, dropPct: number) => health * (1 - dropPct / 100);
