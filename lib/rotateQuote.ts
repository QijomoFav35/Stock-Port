/**
 * Rotate: sell everything you hold of one basket's stocks, buy another basket with the USDC.
 *
 * Sells: each leg goes through Aerodrome on our router when it has a pool there, else o1 (if
 * O1_API_KEY). The USDC used for the buy side is the sum of each sell's guaranteed minimum (Aerodrome
 * min out, or the Chainlink price minus slippage for o1), so in an atomic batch the buys can never
 * spend more than the sells produced: if a sell fills worse, the whole batch reverts and nothing moves.
 * Any USDC above the minimum stays in the wallet.
 * Buys: lib/basketQuote.ts (same routes, NAV drift guard, exact approvals).
 */
import { erc20Abi, formatUnits, getAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { getBasket, type Basket } from "@/lib/baskets";
import { resolveSymbols } from "@/lib/tokenizedStocks";
import { RouteError, quoteBasketBuy, type PortQuote } from "@/lib/basketQuote";
import { BASKET_VAULT, vaultBalances } from "@/lib/basketVault";
import { buildSells, type SellLeg, type SellPlan } from "@/lib/sellQuote";

export type { SellLeg };

export type RotateQuote = {
  from: { id: string; name: string };
  to: { id: string; name: string };
  sells: SellPlan;
  /** USDC (6 decimals) that goes into the buy: the sum of the sells' minimums. */
  usdcIn: string;
  buy: PortQuote;
  expiresAt: number;
};

export async function quoteRotate(p: {
  fromId: string;
  toId: string;
  taker: Address;
  slippageBps?: number;
  maxUsdc: number;
  minUsdc: number;
  /** "vault": rotate what the taker holds in BasketVault (Aerodrome only, bought back into the vault). */
  holder?: "wallet" | "vault";
}): Promise<RotateQuote> {
  const from: Basket = getBasket(p.fromId);
  const to: Basket = getBasket(p.toId);
  if (from.id === to.id) throw new RouteError(400, { error: "same_basket", message: "Pick two different baskets." });
  const slippageBps = p.slippageBps ?? 300;

  const tokens = await resolveSymbols(from.legs.map((l) => l.symbol));
  const fromVault = p.holder === "vault";
  if (fromVault && !BASKET_VAULT) throw new RouteError(400, { error: "vault_off", message: "The basket vault isn't switched on." });
  const balances = fromVault
    ? await vaultBalances(p.taker, tokens.map((t) => getAddress(t.contract_address)))
    : await Promise.all(
        tokens.map((t) =>
          publicClient.readContract({ address: getAddress(t.contract_address), abi: erc20Abi, functionName: "balanceOf", args: [p.taker] }),
        ),
      );
  const held = tokens.map((t, i) => ({ t, amount: balances[i] })).filter((x) => x.amount > 0n);
  if (!held.length) {
    throw new RouteError(400, { error: "nothing_to_rotate", message: `You don't hold any ${from.name} stocks yet.` });
  }

  const { legs, approvals, calls } = await buildSells({ held, taker: p.taker, slippageBps, aerodromeOnly: fromVault });

  const usdcIn = legs.reduce((s, l) => s + BigInt(l.minUsdc), 0n);
  const usd = Number(formatUnits(usdcIn, 6));
  if (usd < p.minUsdc) {
    throw new RouteError(400, { error: "too_small", message: `Your ${from.name} position is worth under $${p.minUsdc}.` });
  }
  if (usd > p.maxUsdc) {
    throw new RouteError(400, { error: "too_large", message: `Rotations are capped at $${p.maxUsdc} during launch.` });
  }

  const buy = await quoteBasketBuy({ legs: to.legs, total: usdcIn, taker: p.taker, slippageBps, ...(fromVault ? { forced: "aerodrome" as const } : {}) });
  if (fromVault && buy.provider !== "aerodrome") throw new RouteError(422, { error: "no_vault_route", message: `${to.name} can't be bought into the vault right now.` });
  if (buy.approval && getAddress(buy.approval.token) !== getAddress(USDC_BASE)) {
    throw new RouteError(502, { error: "unexpected_buy_approval" });
  }
  return {
    from: { id: from.id, name: from.name },
    to: { id: to.id, name: to.name },
    sells: { legs, approvals, calls },
    usdcIn: usdcIn.toString(),
    buy,
    expiresAt: Date.now() + 90_000,
  };
}
