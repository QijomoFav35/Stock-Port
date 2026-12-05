import type { Address } from "viem";

export const BASE_CHAIN_ID = 8453;
/**
 * o1 and 0x routes are off unless NEXT_PUBLIC_ENABLE_AGGREGATOR_ROUTES=1. Their calls go through a generic
 * AllowanceHolder exec that the browser can't fully check, so only Aerodrome (checked call by call) is on by default.
 */
export const AGGREGATORS_ON = process.env.NEXT_PUBLIC_ENABLE_AGGREGATOR_ROUTES === "1";
export const USDC_BASE: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const USDC_DECIMALS = 6;

export const MIN_PORT_USDC = 1;
/** A dust sweep can buy the basket with less, since the user is cleaning up leftovers. */
export const MIN_DUST_PORT_USDC = 1;
/** Guess: per-port cap to limit damage while liquidity is unproven. Tune after first mainnet tests. */
export const MAX_PORT_USDC = Number(process.env.NEXT_PUBLIC_MAX_PORT_USDC ?? 500);

/** Wallet that receives Stock Port fees (NEXT_PUBLIC_FEE_WALLET). Unset = no fee is charged. */
const feeRaw = process.env.NEXT_PUBLIC_FEE_WALLET ?? "";
export const FEE_WALLET: Address | undefined = /^0x[0-9a-fA-F]{40}$/.test(feeRaw) ? (feeRaw as Address) : undefined;
/** Leverage fee: 0.3% of the position size (margin x leverage), taken from the margin in the same bundle. */
export const LEVERAGE_FEE_BPS = 30n;
