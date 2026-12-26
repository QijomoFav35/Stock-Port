/**
 * Sell tokenized stocks for USDC.
 *
 * buildSells routes each leg: Aerodrome on our router when its pool holds at least $1,000 of USDC,
 * else o1 (only with O1_API_KEY and aggregator routes on). Each leg carries a guaranteed minimum:
 * the Chainlink price minus slippage, enforced onchain by Aerodrome's amountOutMinimum. Rotate uses
 * it for its sell half; quoteSell uses it on its own so people can cash out to USDC.
 */
import { erc20Abi, formatUnits, getAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { AGGREGATORS_ON } from "@/lib/constants";
import { getBasket, UNIVERSE } from "@/lib/baskets";
import { resolveSymbols, type TokenizedStock } from "@/lib/tokenizedStocks";
import { BASKET_VAULT, vaultBalances } from "@/lib/basketVault";
import { buildAerodromeSells, feedPrice, findDeepestPool, routerMulticall, AERODROME_ROUTER } from "@/lib/aerodrome";
import { createO1SellOrder } from "@/lib/o1";
import { shareOf } from "@/lib/sellShare";
import { RouteError, type PortCall, type Provider } from "@/lib/basketQuote";

export type SellLeg = {
  symbol: string;
  token: Address;
  decimals: number;
  /** Raw token amount sold. */
  amountIn: string;
  /** Guaranteed USDC (6 decimals) from this sell. */
  minUsdc: string;
  provider: Exclude<Provider, "0x">;
};

export type SellPlan = {
  legs: SellLeg[];
  /** Exact-amount approvals of each stock to the contract that sells it. */
  approvals: { token: Address; symbol: string; spender: Address; amount: string }[];
  calls: (PortCall & { provider: Exclude<Provider, "0x"> })[];
};

const APPROVE = "0x095ea7b3";
const MIN_POOL_FOR_SELL = 1_000n * 10n ** 6n;

export async function buildSells(p: {
  held: { t: TokenizedStock; amount: bigint }[];
  taker: Address;
  slippageBps: number;
  /** Stocks held in BasketVault can only be sold on Aerodrome (the vault's router). */
  aerodromeOnly?: boolean;
}): Promise<SellPlan> {
  const { slippageBps } = p;
  // Route each leg: Aerodrome on our router if its pool is deep enough, else o1.
  const routed = await Promise.all(
    p.held.map(async ({ t, amount }) => {
      const token = getAddress(t.contract_address);
      const pool = await findDeepestPool(token).catch(() => undefined);
      return { t, token, amount, via: pool && pool.usdc >= MIN_POOL_FOR_SELL ? ("aerodrome" as const) : ("o1" as const) };
    }),
  );
  const noRoute = routed.filter((r) => r.via === "o1" && (p.aerodromeOnly || !(AGGREGATORS_ON && process.env.O1_API_KEY))).map((r) => r.t.symbol);
  if (noRoute.length) {
    throw new RouteError(422, { error: "no_sell_route", symbols: noRoute, message: `No route to sell ${noRoute.join(", ")} right now.` });
  }

  const legs: SellLeg[] = [];
  const approvals: SellPlan["approvals"] = [];
  const calls: SellPlan["calls"] = [];

  const aero = routed.filter((r) => r.via === "aerodrome");
  if (aero.length) {
    const built = await buildAerodromeSells({
      legs: aero.map((r) => ({ symbol: r.t.symbol, token: r.token, decimals: r.t.decimals, amountIn: r.amount })),
      recipient: p.taker,
      slippageBps,
    });
    built.forEach((b, i) => {
      legs.push({ symbol: b.symbol, token: b.token, decimals: aero[i].t.decimals, amountIn: b.amountIn.toString(), minUsdc: b.minUsdc.toString(), provider: "aerodrome" });
      approvals.push({ token: b.token, symbol: b.symbol, spender: AERODROME_ROUTER, amount: b.amountIn.toString() });
    });
    // All Aerodrome sells in one router multicall: one wallet prompt instead of one per stock.
    calls.push({ ...routerMulticall(built.map((b) => b.call.data)), label: `Sell ${built.map((b) => b.symbol).join(", ")}`, provider: "aerodrome" });
  }

  for (const r of routed.filter((x) => x.via === "o1")) {
    const price = await feedPrice(r.t.symbol, r.token);
    if (!price) throw new RouteError(422, { error: "no_price", symbols: [r.t.symbol], message: `No reference price for ${r.t.symbol}.` });
    const order = await createO1SellOrder({
      signer: p.taker,
      token: r.token,
      tokenUiAmount: formatUnits(r.amount, r.t.decimals),
      slippageBps,
    });
    if (order.transactions.some((tx) => tx.permit2)) {
      throw new RouteError(422, { error: "o1_permit2_sell", message: `o1 asked for a Permit2 signature to sell ${r.t.symbol}; not supported yet.` });
    }
    let spender: Address | undefined;
    const kept = order.transactions.filter((tx) => {
      if (tx.data.slice(0, 10).toLowerCase() !== APPROVE) return true;
      if (getAddress(tx.to) !== r.token) throw new RouteError(502, { error: "o1_unexpected_approve", detail: tx.to });
      spender = getAddress(("0x" + tx.data.slice(34, 74)) as Address);
      return false;
    });
    const usd = (Number(formatUnits(r.amount, r.t.decimals)) * price * (10_000 - slippageBps)) / 10_000;
    legs.push({
      symbol: r.t.symbol,
      token: r.token,
      decimals: r.t.decimals,
      amountIn: r.amount.toString(),
      minUsdc: BigInt(Math.floor(usd * 1e6)).toString(),
      provider: "o1",
    });
    if (spender) approvals.push({ token: r.token, symbol: r.t.symbol, spender, amount: r.amount.toString() });
    kept.forEach((tx, j) =>
      calls.push({
        to: tx.to,
        data: tx.data,
        value: tx.value,
        label: kept.length > 1 ? `Sell ${r.t.symbol} (${j + 1}/${kept.length})` : `Sell ${r.t.symbol}`,
        provider: "o1",
      }),
    );
  }
  return { legs, approvals, calls };
}

export type SellQuote = {
  /** What was sold: a basket or one stock. */
  target: { kind: "basket" | "stock"; id: string; name: string };
  /** Share of each holding sold, in basis points (2500 = 25%), with decimals for an exact dollar amount. */
  pctBps: number;
  sells: SellPlan;
  /** USDC (6 decimals) you get at least: the sum of the sells' minimums. */
  minUsdc: string;
  /** USD value of what you sell at the Chainlink reference price (NAV). */
  navUsd: number;
  slippageBps: number;
  expiresAt: number;
};

/** Sell `pctBps` of what the wallet holds of a basket's stocks, or of one stock, for USDC. */
export async function quoteSell(p: {
  basketId?: string;
  symbol?: string;
  pctBps: number;
  taker: Address;
  slippageBps?: number;
  /** "vault": sell what the taker holds in BasketVault instead of the wallet. */
  holder?: "wallet" | "vault";
  /** Agents get Aerodrome only: exact approvals and a minimum enforced onchain. */
  aerodromeOnly?: boolean;
}): Promise<SellQuote> {
  const slippageBps = p.slippageBps ?? 300;
  if (!(p.pctBps > 0) || p.pctBps > 10_000) {
    throw new RouteError(400, { error: "bad_pct", message: "Pick how much to sell, up to 100%." });
  }
  let target: SellQuote["target"];
  let symbols: string[];
  if (p.basketId) {
    const b = getBasket(p.basketId);
    target = { kind: "basket", id: b.id, name: b.name };
    symbols = b.legs.map((l) => l.symbol);
  } else if (p.symbol && (UNIVERSE as readonly string[]).includes(p.symbol)) {
    target = { kind: "stock", id: p.symbol, name: p.symbol };
    symbols = [p.symbol];
  } else {
    throw new RouteError(400, { error: "bad_target", message: "Pick a basket or a stock to sell." });
  }

  const tokens = await resolveSymbols(symbols);
  const fromVault = p.holder === "vault";
  if (fromVault && !BASKET_VAULT) throw new RouteError(400, { error: "vault_off", message: "The basket vault isn't switched on." });
  const balances = fromVault
    ? await vaultBalances(p.taker, tokens.map((t) => getAddress(t.contract_address)))
    : await Promise.all(
        tokens.map((t) =>
          publicClient.readContract({ address: getAddress(t.contract_address), abi: erc20Abi, functionName: "balanceOf", args: [p.taker] }),
        ),
      );
  // Max sells the whole balance, so no dust is left behind.
  if (!balances.some((b) => b > 0n)) throw new RouteError(400, { error: "nothing_to_sell", message: `You don't hold any ${target.name} yet.` });
  const held = tokens
    .map((t, i) => ({ t, amount: shareOf(balances[i], p.pctBps) }))
    .filter((x) => x.amount > 0n);
  if (!held.length) {
    throw new RouteError(400, { error: "too_small", message: "That amount is too small to sell." });
  }

  const sells = await buildSells({ held, taker: p.taker, slippageBps, aerodromeOnly: fromVault || p.aerodromeOnly });
  const minUsdc = sells.legs.reduce((s, l) => s + BigInt(l.minUsdc), 0n);
  if (minUsdc === 0n) throw new RouteError(400, { error: "too_small", message: "That amount is too small to sell." });
  // The minimum is NAV minus slippage on every leg, so NAV is the minimum grossed back up.
  const navUsd = Number(formatUnits(minUsdc, 6)) / ((10_000 - slippageBps) / 10_000);

  return {
    target,
    pctBps: p.pctBps,
    sells,
    minUsdc: minUsdc.toString(),
    navUsd,
    slippageBps,
    expiresAt: Date.now() + 90_000,
  };
}
