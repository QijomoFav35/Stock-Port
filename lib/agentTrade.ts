/**
 * One-stock buys and sells for AI agents (the MCP server): unsigned Base txs, checked before they are handed over.
 * The minimum out is the Chainlink price minus slippage, so a pool further off than the slippage would only revert.
 * That is checked here first and refused in words, so the agent doesn't pay gas to find out.
 */
import { encodeFunctionData, erc20Abi, formatUnits, getAddress, parseUnits, type Address, type Hex } from "viem";
import { UNIVERSE, findBasket } from "@/lib/baskets";
import { quoteBasketBuy, RouteError, type PortCall } from "@/lib/basketQuote";
import { quoteSell } from "@/lib/sellQuote";
import { PlanError } from "@/lib/loanPlan";
import { getPegHealth } from "@/lib/pegHealth";
import { resolveSymbols } from "@/lib/tokenizedStocks";
import { publicClient } from "@/lib/publicClient";
import { withBuilderCode } from "@/lib/attribution";
import { MAX_PORT_USDC, MIN_PORT_USDC, USDC_BASE } from "@/lib/constants";

export type AgentTradeTx = { to: Address; data: Hex; value: "0"; chainId: 8453; description: string };
export const AGENT_SLIPPAGE_BPS = 100;

/** "nvda", "NVDAc" → "NVDAc". */
export function agentSymbol(raw: string): string {
  const s = raw.trim().toUpperCase();
  const hit = UNIVERSE.find((u) => u.toUpperCase() === s || u.toUpperCase() === `${s}C`);
  if (!hit) throw new PlanError(`Unknown stock "${raw.slice(0, 20)}". Use one of ${UNIVERSE.join(", ")}.`);
  return hit;
}

const swapTx = (c: PortCall): AgentTradeTx => {
  if (BigInt(c.value || "0x0") !== 0n) throw new Error("unexpected ETH value in a stock trade");
  return { to: c.to, data: withBuilderCode(c.data), value: "0", chainId: 8453, description: c.label };
};

async function approvalTx(wallet: Address, token: Address, spender: Address, amount: bigint, description: string): Promise<AgentTradeTx[]> {
  const have = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [wallet, spender] });
  if (have >= amount) return [];
  const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] });
  return [{ to: token, data: withBuilderCode(data), value: "0", chainId: 8453, description }];
}

/** Refuse when a pool is already past the slippage on the side that hurts: above NAV for a buy, below it for a sell. */
async function checkGap(symbols: string[], side: "buy" | "sell", slippageBps: number) {
  const pegs = await getPegHealth(await resolveSymbols(symbols));
  for (const p of pegs) {
    if (p.spreadPct === undefined) continue;
    const worseBps = (side === "buy" ? p.spreadPct : -p.spreadPct) * 100;
    if (worseBps >= slippageBps) {
      throw new PlanError(
        `Not sent: the ${p.symbol} pool is ${Math.abs(p.spreadPct).toFixed(2)}% ${side === "buy" ? "above" : "below"} its reference price, past your ${slippageBps / 100}% slippage, so the ${side} would fail. Try later or raise slippageBps.`,
      );
    }
  }
  return pegs.map((p) => ({ symbol: p.symbol, pool: p.poolPrice, nav: p.refPrice, gapPct: p.spreadPct }));
}

export async function buildStockBuy(p: { wallet: Address; symbol: string; usdc: string; slippageBps?: number }) {
  const symbol = agentSymbol(p.symbol);
  const slippageBps = p.slippageBps ?? AGENT_SLIPPAGE_BPS;
  if (Number(p.usdc) < MIN_PORT_USDC || Number(p.usdc) > MAX_PORT_USDC) throw new PlanError(`Spend between $${MIN_PORT_USDC} and $${MAX_PORT_USDC}.`);
  const total = parseUnits(p.usdc, 6);
  const bal = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [p.wallet] });
  if (bal < total) throw new PlanError(`Not enough USDC: the wallet has $${formatUnits(bal, 6)}.`);
  const prices = await checkGap([symbol], "buy", slippageBps);
  const q = await quoteBasketBuy({ legs: [{ symbol, weightBps: 10_000 }], total, taker: p.wallet, slippageBps, forced: "aerodrome" });
  const leg = q.legs[0];
  const transactions = q.approval
    ? await approvalTx(p.wallet, q.approval.token, q.approval.spender, BigInt(q.approval.amount), `Approve exactly $${p.usdc} USDC for the swap router`)
    : [];
  transactions.push(...q.calls.map(swapTx));
  return {
    ok: true,
    summary: `Buy ${symbol} with $${p.usdc} USDC. Send the txs in order, within 10 minutes.`,
    minShares: leg.minBuyAmount ? formatUnits(BigInt(leg.minBuyAmount), leg.decimals) : undefined,
    prices,
    transactions,
  };
}

export async function buildAgentSell(p: { wallet: Address; symbol?: string; basket?: string; percent?: number; slippageBps?: number }) {
  if (Boolean(p.symbol) === Boolean(p.basket)) throw new PlanError("Send a stock or a basket, not both.");
  const slippageBps = p.slippageBps ?? AGENT_SLIPPAGE_BPS;
  const symbol = p.symbol ? agentSymbol(p.symbol) : undefined;
  const basket = p.basket ? findBasket(p.basket) : undefined;
  if (p.basket && !basket) throw new PlanError(`Unknown basket "${p.basket.slice(0, 20)}". Use stockport_baskets.`);
  const percent = p.percent ?? 100;
  const q = await quoteSell({ symbol, basketId: basket?.id, pctBps: Math.round(percent * 100), taker: p.wallet, slippageBps, aerodromeOnly: true }).catch((e) => {
    if (e instanceof RouteError && e.body.error === "nothing_to_sell") throw new PlanError(`Nothing to sell: this wallet holds no ${symbol ?? basket?.name}. Stocks in the basket vault are sold on the site.`);
    throw e;
  });
  const prices = await checkGap(q.sells.legs.map((l) => l.symbol), "sell", slippageBps);
  const transactions = (
    await Promise.all(q.sells.approvals.map((a) => approvalTx(p.wallet, getAddress(a.token), a.spender, BigInt(a.amount), `Approve exactly the ${a.symbol} being sold`)))
  ).flat();
  transactions.push(...q.sells.calls.map(swapTx));
  return {
    ok: true,
    summary: `Sell ${percent}% of the wallet's ${q.target.name} for at least $${Number(formatUnits(BigInt(q.minUsdc), 6)).toFixed(2)} USDC. Send the txs in order, within 10 minutes.`,
    minUsdc: formatUnits(BigInt(q.minUsdc), 6),
    prices,
    transactions,
  };
}
