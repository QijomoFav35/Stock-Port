/**
 * Stock perps on Veranta (Avantis until September 2026), a perps exchange on Base.
 * Stock Port draws the screen and builds the setup. Veranta holds the margin, fills the orders and closes losing trades.
 *
 * Enable Trading: the browser makes a key that Veranta accepts for orders only. It can't withdraw, approve or add other
 * keys. The user's wallet turns it on once, with a USDC limit that fits the order. Veranta takes the app fee only on orders this key signs.
 * Everything that is specific to Veranta lives in this file, lib/perpMarkets.ts and lib/perpClient.ts.
 */
import { encodeFunctionData, erc20Abi, getAddress, isAddressEqual, type Address, type Hex } from "viem";
import { UNIVERSE } from "@/lib/baskets";
import { USDC_BASE } from "@/lib/constants";

export const PERPS = {
  router: getAddress("0x44914408af82bC9983bbb330e3578E1105e11d4e"),
  /** Pulls margin. The first of the two USDC approvals. */
  storage: getAddress("0x8a311D7048c35985aa31C131B9A13e03a5f7422d"),
  /** Pulls the app fee, inside the caps registered for our code. The second approval. */
  feeRegistry: getAddress("0xeDA810c70769a7221fB7e640D974534026719975"),
} as const;
export const PERPS_TERMS = "https://www.veranta.xyz/docs/tos";

const code = (process.env.NEXT_PUBLIC_PERPS_CODE ?? "").trim();
/** Our code on Veranta, registered from /deploy-perps. Unset = orders carry no Stock Port fee. */
export const PERPS_CODE: string | undefined = /^[A-Za-z0-9_-]{1,31}$/.test(code) ? code : undefined;
/** Percent of the position's size, on each market open and close. */
export const PERPS_FEE_PCT = 0.05;
/** The most our code can ever charge, set when it is registered. */
export const PERPS_FEE_CAP_PCT = 0.1;

const DOLLAR = 1_000_000n;
/** What Veranta may pull for this order's margin: the margin plus 2% for price moves while signing, up to the next whole dollar. */
export const marginLimit = (margin: bigint) => ((margin * 102n) / 100n / DOLLAR + 1n) * DOLLAR;
/** What Veranta may pull for app fees: $1, which lasts for $2,000 of orders, or more when one order needs it. */
export const feeLimit = (fee: bigint) => (fee * 2n > DOLLAR ? fee * 2n : DOLLAR);
export const SESSION_SECONDS = 30 * 86_400;
export const SLIPPAGE_PCT = 1;
/** Our own ceiling. Veranta allows up to 25x on some stocks in market hours and drops to 5x around weekends, holidays and big news. */
export const MAX_LEVERAGE = 5;
/** Veranta closes a position once it has lost this share of its margin. */
const LIQUIDATED_AT = 0.85;

/** Veranta's name for each Stock Port stock. */
const TICKER: Record<string, string> = { GOOGLc: "GOOG" };
export const perpTicker = (symbol: string) => TICKER[symbol] ?? symbol.replace(/c$/, "");
export const PERP_SYMBOLS: readonly string[] = UNIVERSE;

export type PerpMarket = {
  symbol: string;
  pair: number;
  /** Name of its price feed, for the chart. */
  feed: string;
  /** Its number on the live price stream. */
  live?: number;
  price?: number;
  /** Price 24 hours ago. */
  before?: number;
  /** Open positions on both sides, in dollars. */
  interest: number;
  /** Percent between the mark price and the fill. */
  spread: number;
  minLev: number;
  maxLev: number;
  /** Smallest position, in dollars. */
  minSize: number;
  open: boolean;
  /** Veranta takes no new positions here right now. Closing still works. */
  closeOnly?: boolean;
  /** Unix seconds. */
  nextOpen?: number;
  /** Percent of the position per hour. Positive: you pay it. Negative: you receive it. */
  hourlyLong: number;
  hourlyShort: number;
  /** Open positions one wallet may have in this market. */
  maxTrades: number;
  /** Dollars of new positions the market still takes. */
  room: number;
};
export type PerpSide = "long" | "short";
export type PerpPosition = {
  id: string;
  pair: number;
  index: number;
  symbol: string;
  side: PerpSide;
  margin: number;
  lev: number;
  entry: number;
  liq: number;
  /** Funding and borrow cost so far, in dollars. Positive: you owe it. */
  cost: number;
  /** Take profit and stop loss prices, when set. */
  tp?: number;
  sl?: number;
  openedAt?: number;
};
export type PerpOrder = { id: string; pair: number; index: number; symbol: string; side: PerpSide; margin: number; lev: number; price: number };
/** The most a position can gain, in percent of its margin. Veranta sets this as the take profit when none is given. */
export const MAX_GAIN_PCT = 1000;

/** Why a take profit or stop loss can't be used, or undefined when both are fine. */
export function triggerError(ref: number, side: PerpSide, lev: number, tp?: number, sl?: number): string | undefined {
  const long = side === "long";
  if (tp !== undefined && !(tp > 0 && (long ? tp > ref : tp < ref))) return `Take profit must be ${long ? "above" : "below"} the entry price`;
  if (sl !== undefined && !(sl > 0 && (long ? sl < ref : sl > ref))) return `Stop loss must be ${long ? "below" : "above"} the entry price`;
  if (sl !== undefined && (Math.abs(sl - ref) / ref) * lev * 100 > 80) return "Stop loss is too close to the liquidation price";
}

export const liquidationPrice = (entry: number, lev: number, side: PerpSide) => entry * (side === "long" ? 1 - LIQUIDATED_AT / lev : 1 + LIQUIDATED_AT / lev);
export const appFee = (size: number) => (PERPS_CODE ? (size * PERPS_FEE_PCT) / 100 : 0);
/** Profit or loss before closing, after the cost so far. */
export const pnl = (p: PerpPosition, price: number) => p.margin * p.lev * (price / p.entry - 1) * (p.side === "long" ? 1 : -1) - p.cost;

/** The only router calls Stock Port ever builds, and so the only ones it pays gas for. */
export const isPerpsSetup = (data: string) => [SET_DELEGATE, REMOVE_DELEGATE].includes(data.slice(0, 10).toLowerCase());
/** The two selectors on the live router. Checked against Veranta's own transaction builder on 2026-12-24. */
const SET_DELEGATE = "0xd6a510d9";
const REMOVE_DELEGATE = "0x67e7646f";

const word = (v: bigint | Address) => (typeof v === "bigint" ? v.toString(16) : v.slice(2).toLowerCase()).padStart(64, "0");
export type SetupCall = { to: Address; data: Hex; label: string };
/** The limits to set, in raw USDC. 0 = that limit is already high enough. */
export type SetupNeed = { margin: bigint; fee: bigint; key: boolean };
const approve = (spender: Address, amount: bigint) => encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] });

/** The wallet's one-time setup, as plain transactions. Only what is missing. Built here, never taken from an API. */
export function setupCalls(need: SetupNeed, session: Address, expiry: number): SetupCall[] {
  return [
    ...(need.margin ? [{ to: USDC_BASE as Address, data: approve(PERPS.storage, need.margin), label: "Set your trading limit" }] : []),
    ...(need.fee ? [{ to: USDC_BASE as Address, data: approve(PERPS.feeRegistry, need.fee), label: "Set your fee limit" }] : []),
    ...(need.key ? [{ to: PERPS.router, data: `${SET_DELEGATE}${word(session)}${word(BigInt(expiry))}` as Hex, label: "Enable trading" }] : []),
  ];
}
export const revokeCall = (session: Address): SetupCall => ({ to: PERPS.router, data: `${REMOVE_DELEGATE}${word(session)}` as Hex, label: "Disable trading" });

/** Last check before the wallet opens: only our limits to Veranta's two contracts, and only this browser's key. */
export function assertSetup(c: SetupCall, session: Address, need: SetupNeed = { margin: 0n, fee: 0n, key: true }) {
  const ok = isAddressEqual(c.to, USDC_BASE as Address)
    ? (need.margin > 0n && c.data === approve(PERPS.storage, need.margin)) || (need.fee > 0n && c.data === approve(PERPS.feeRegistry, need.fee))
    : isAddressEqual(c.to, PERPS.router) && (c.data.startsWith(SET_DELEGATE) || c.data.startsWith(REMOVE_DELEGATE)) && c.data.slice(10, 74) === word(session);
  if (!ok) throw new Error("Stopped for your safety: this isn't the setup you asked for. Nothing was sent to your wallet.");
}
