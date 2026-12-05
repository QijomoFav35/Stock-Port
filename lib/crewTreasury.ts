/**
 * Crew vaults (contracts/CrewVault.sol): a crew's coin fees pay down its loan, then buy the crew's stock basket and
 * supply it on Aave. Opens in one tx, controlled by the crew creator (starter limits) until they upgrade it to a Safe.
 * The older Safe-only CrewTreasuryFactory stays readable for stats. Client-safe: addresses, ABIs, basket mapping.
 */
import { getAddress, isAddress, type Address } from "viem";
import { getBasket } from "@/lib/baskets";
import { stockReserve } from "@/lib/aave";

const raw = process.env.NEXT_PUBLIC_CREW_TREASURY_FACTORY ?? "";
export const TREASURY_FACTORY: Address | undefined = isAddress(raw) ? getAddress(raw) : undefined;
const rawVault = process.env.NEXT_PUBLIC_CREW_VAULT_FACTORY ?? "";
export const VAULT_FACTORY: Address | undefined = isAddress(rawVault) ? getAddress(rawVault) : undefined;
/** Clanker v4 fee locker on Base (set after checking it on Basescan). Empty = no "Claim Clanker fees" button. */
const rawLocker = process.env.NEXT_PUBLIC_CLANKER_FEE_LOCKER ?? "";
export const CLANKER_FEE_LOCKER: Address | undefined = isAddress(rawLocker) ? getAddress(rawLocker) : undefined;
export const WETH_BASE: Address = "0x4200000000000000000000000000000000000006";

export const vaultFactoryAbi = [
  { type: "function", name: "vaultOf", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "address" }] },
  { type: "function", name: "vaultCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "create",
    stateMutability: "nonpayable",
    inputs: [
      { type: "bytes32", name: "crewId" },
      { type: "address[]", name: "stocks" },
      { type: "uint16[]", name: "weightsBps" },
    ],
    outputs: [{ type: "address" }],
  },
] as const;

export const treasuryFactoryAbi = [
  { type: "function", name: "treasuryOf", stateMutability: "view", inputs: [{ type: "bytes32" }], outputs: [{ type: "address" }] },
  { type: "function", name: "treasuryCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "create",
    stateMutability: "nonpayable",
    inputs: [
      { type: "bytes32", name: "crewId" },
      { type: "address", name: "safe" },
      { type: "address[]", name: "stocks" },
      { type: "uint16[]", name: "weightsBps" },
    ],
    outputs: [{ type: "address" }],
  },
] as const;

export const treasuryAbi = [
  { type: "function", name: "controller", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "isSafe", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
  { type: "function", name: "STARTER_MAX_DEBT", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "upgradeToSafe", stateMutability: "nonpayable", inputs: [{ type: "address", name: "safe" }], outputs: [] },
  {
    type: "function",
    name: "claimFees",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "locker" },
      { type: "address", name: "token" },
    ],
    outputs: [],
  },
  { type: "function", name: "healthFloor", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "basket",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        type: "tuple[]",
        components: [
          { type: "address", name: "token" },
          { type: "address", name: "feed" },
          { type: "uint8", name: "decimals" },
          { type: "uint8", name: "feedDecimals" },
          { type: "int24", name: "tickSpacing" },
          { type: "uint16", name: "weightBps" },
          { type: "uint32", name: "reserveId" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "position",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { type: "uint256[]", name: "supplied" },
      { type: "uint256", name: "debt" },
      { type: "uint256", name: "health" },
      { type: "uint256", name: "idleUsdc" },
      { type: "uint256", name: "idleWeth" },
    ],
  },
  { type: "function", name: "invest", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "harvestWeth", stateMutability: "nonpayable", inputs: [], outputs: [] },
  {
    type: "function",
    name: "borrow",
    stateMutability: "nonpayable",
    inputs: [
      { type: "uint256", name: "amount" },
      { type: "address", name: "to" },
    ],
    outputs: [],
  },
] as const;

export const feedAbi = [
  {
    type: "function",
    name: "latestRoundData",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }],
  },
] as const;

export const safeAbi = [
  { type: "function", name: "getThreshold", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "getOwners", stateMutability: "view", inputs: [], outputs: [{ type: "address[]" }] },
] as const;

export type TreasuryLeg = { symbol: string; token: Address; weightBps: number };

/**
 * The treasury basket for a crew: its basket's stocks that can back an Aave loan, re-weighted to 100%.
 * A basket with none of them (for example crypto stocks) falls back to Big 7.
 */
export function treasuryLegs(basketId: string): { legs: TreasuryLeg[]; fallback: boolean } {
  const pick = (id: string) =>
    getBasket(id)
      .legs.map((l) => ({ l, r: stockReserve(l.symbol) }))
      .filter((x) => x.r)
      .slice(0, 8);
  let rows = pick(basketId);
  const fallback = rows.length === 0;
  if (fallback) rows = pick("big7");
  const total = rows.reduce((s, x) => s + x.l.weightBps, 0);
  let left = 10_000;
  const legs = rows.map((x, i) => {
    const w = i === rows.length - 1 ? left : Math.floor((x.l.weightBps * 10_000) / total);
    left -= w;
    return { symbol: x.l.symbol, token: x.r!.token, weightBps: w };
  });
  return { legs, fallback };
}
