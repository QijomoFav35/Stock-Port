/**
 * POST /api/mcp: Stock Port as an MCP server (Streamable HTTP, JSON responses, no session, no API key).
 * Any agent runtime that speaks MCP (AI coding agents, Bankr, OpenClaw...) can read Stock Port and get
 * ready-to-sign Base transactions. It never holds keys, signs or sends: the agent's own wallet does that, after the
 * user approves. Every transaction carries the Stock Port Builder Code.
 *
 * Tokenized stocks are not available to persons in the US, UK or other restricted regions. The caller is the agent's
 * server, so its IP says nothing about the user: the agent must only act for eligible users (same as /api/bankr).
 */
import { NextResponse, type NextRequest } from "next/server";
import { blockedBrowser } from "@/lib/agentRegion";
import { z } from "zod";
import { encodeFunctionData, erc20Abi, getAddress, parseUnits, type Address, type Hex } from "viem";
import { BASKETS, UNIVERSE, findBasket } from "@/lib/baskets";
import { quoteBasketBuy, RouteError, errText } from "@/lib/basketQuote";
import { buildLoanPlan, PlanError } from "@/lib/loanPlan";
import { buildGuardPlan } from "@/lib/guardPlan";
import { buildSpendPay } from "@/lib/spendPlan";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { getPegHealth } from "@/lib/pegHealth";
import { marketNow } from "@/lib/marketSession";
import { buildAgentSell, buildStockBuy } from "@/lib/agentTrade";
import { SITE_URL } from "@/lib/briefInfo";
import { SERVICES, exampleUrl } from "@/lib/agentServices";
import type { SameTools } from "@/lib/agentTools";
import { X402_ON } from "@/lib/x402";
import { getUsage } from "@/lib/usage";
import { getBasketPulse } from "@/lib/basketPulse";
import { PAYWALL_ON, paymentRequired } from "@/lib/paywall";
import { withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { MAX_PORT_USDC, MIN_PORT_USDC, USDC_BASE } from "@/lib/constants";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

const PROTOCOL = "2025-06-18";
const SERVER = { name: "stock-port", title: "Stock Port", version: "1.0.0" };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id", "cache-control": "no-store" };

const wallet = { type: "string", description: "The user's wallet on Base (0x...)" };
const ELIGIBLE = " Only for users outside the US, UK and other restricted regions.";

const eligible = { type: "boolean", description: "True only when the wallet's owner confirmed they are 18 or older, not a US person, and not in the US, the UK or another restricted region" };
const slippageBps = { type: "number", description: "Max slippage vs NAV in bps, 10 to 300, default 100" };

const TOOLS = [
  { name: "stockport_markets", description: "Live tokenized stock prices on Base: Aerodrome pool price vs Chainlink NAV, gap %, pool depth, and the US market session.", inputSchema: { type: "object", properties: {} } },
  {
    name: "stockport_scan",
    description: "Every basket ranked right now by data: widest pool vs NAV gap among its stocks (lower is safer to trade), Aave supply reward, past 7 and 30 day return, and thinnest pool. A ranking of facts, not advice.",
    inputSchema: { type: "object", properties: {} },
  },
  { name: "stockport_baskets", description: "The themed stock baskets (id, name, thesis, stocks and weights).", inputSchema: { type: "object", properties: {} } },
  {
    name: "stockport_buy_basket",
    description: `Unsigned Base txs that buy a basket with USDC on Aerodrome ($${MIN_PORT_USDC} to $${MAX_PORT_USDC}). Each swap has a minimum out from the Chainlink price; refused when a pool is too far off NAV.${ELIGIBLE}`,
    inputSchema: { type: "object", properties: { wallet, basket: { type: "string", description: "Basket id from stockport_baskets, e.g. big7" }, usdc: { type: "string", description: "Dollars of USDC to spend, e.g. \"5\"" }, slippageBps, eligible }, required: ["wallet", "basket", "usdc", "eligible"] },
  },
  {
    name: "stockport_buy_stock",
    description: `Unsigned Base txs that buy one stock with USDC on Aerodrome ($${MIN_PORT_USDC} to $${MAX_PORT_USDC}). Minimum out from the Chainlink price; refused when the pool is already past the slippage.${ELIGIBLE}`,
    inputSchema: { type: "object", properties: { wallet, stock: { type: "string", description: "e.g. NVDAc" }, usdc: { type: "string", description: "Dollars of USDC to spend, e.g. \"5\"" }, slippageBps, eligible }, required: ["wallet", "stock", "usdc", "eligible"] },
  },
  {
    name: "stockport_sell",
    description: `Unsigned Base txs that sell one stock, or a basket's stocks, from the wallet to USDC on Aerodrome. Exact approvals, minimum out from the Chainlink price. Stocks in the basket vault are not included.${ELIGIBLE}`,
    inputSchema: { type: "object", properties: { wallet, stock: { type: "string", description: "e.g. NVDAc. Send stock or basket." }, basket: { type: "string", description: "Basket id from stockport_baskets" }, percent: { type: "number", description: "Share of the holding to sell, 1 to 100, default 100" }, slippageBps }, required: ["wallet"] },
  },
  {
    name: "stockport_loan",
    description: `Aave V4 loan against tokenized stocks: status, or unsigned txs to borrow (deposit stock + borrow USDC), top up collateral, or repay.${ELIGIBLE}`,
    inputSchema: { type: "object", properties: { wallet, eligible: { ...eligible, description: `${eligible.description}. Needed for borrow and topup` }, action: { type: "string", enum: ["status", "borrow", "topup", "repay"] }, stock: { type: "string", description: "e.g. NVDAc" }, deposit: { type: "string", description: "Stock units to deposit, e.g. \"0.05\"" }, usdc: { type: "string", description: "Dollars to borrow or repay, or \"all\" for repay" } }, required: ["wallet", "action"] },
  },
  {
    name: "stockport_loan_guard",
    description: "Loan Guard: a USDC reserve that repays the user's Aave loan before liquidation, stricter over the weekend. Status, or unsigned txs to arm, fund or withdraw.",
    inputSchema: { type: "object", properties: { wallet, action: { type: "string", enum: ["status", "arm", "fund", "withdraw"] }, preset: { type: "string", enum: ["relaxed", "balanced", "tight"] }, usdc: { type: "string", description: "Dollars to add or take out (\"all\" for withdraw)" } }, required: ["wallet", "action"] },
  },
  {
    name: "stockport_spend",
    description: "Spend Agent: the unsigned tx for the agent to pay an approved payee by borrowing that USDC against the user's stocks on Aave V4, without selling. Must be sent by the agent address the user set.",
    inputSchema: { type: "object", properties: { wallet, agent: { type: "string", description: "The agent address the user approved" }, payee: { type: "string" }, usdc: { type: "string" }, memo: { type: "string", description: "Up to 31 bytes" } }, required: ["wallet", "agent", "payee", "usdc"] },
  },
  { name: "stockport_paid_services", description: "What agents can pay for over x402 in USDC on Base: price, URL, inputs and an example answer of each service. You are charged only when an answer is ready.", inputSchema: { type: "object", properties: {} } },
  { name: "stockport_gap_brief_offer", description: "Payment details for one paid service through the Spend Agent (USDC borrowed against stocks), with a one-time memo for stockport_spend.", inputSchema: { type: "object", properties: { service: { type: "string", enum: SERVICES.map((s) => s.id), description: "Default brief" } } } },
  { name: "stockport_stats", description: "Public onchain usage of Stock Port, counted by its Builder Code: txs, wallets, by kind.", inputSchema: { type: "object", properties: {} } },
] as const;
// The list in Docs and /AGENTS.md names exactly these commands.
void (true satisfies SameTools<(typeof TOOLS)[number]["name"]>);

const Addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/).transform((a) => getAddress(a.toLowerCase()));
const Money = z.string().regex(/^\d+(\.\d{1,6})?$/);
const Slippage = z.number().int().min(10).max(300).optional();
type Tx = { to: Address; data: Hex; value: "0"; chainId: 8453; description: string };

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "stockport_markets": {
      const all = await listTokenizedStocks();
      const peg = await getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)));
      return { ...marketNow(), stocks: peg.map((p) => ({ symbol: p.symbol, pool: p.poolPrice, nav: p.refPrice, gapPct: p.spreadPct, status: p.status, poolUsdc: p.poolUsdc })) };
    }
    case "stockport_scan": {
      const all = await listTokenizedStocks();
      const [peg, pulse] = await Promise.all([getPegHealth(all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol))), getBasketPulse()]);
      const by = new Map(peg.map((p) => [p.symbol, p]));
      const rows = BASKETS.map((b) => {
        const legs = b.legs.map((l) => by.get(l.symbol));
        const gaps = legs.map((p) => Math.abs(p?.spreadPct ?? NaN)).filter(Number.isFinite);
        const depth = legs.map((p) => p?.poolUsdc ?? NaN).filter(Number.isFinite);
        const pu = pulse.baskets.find((x) => x.id === b.id);
        const maxGapPct = gaps.length ? Number(Math.max(...gaps).toFixed(2)) : null;
        const thinnestPoolUsdc = depth.length ? Math.round(Math.min(...depth)) : null;
        const tradable = maxGapPct !== null && maxGapPct <= 2;
        return {
          id: b.id,
          name: b.name,
          tradableNow: tradable,
          maxGapPct,
          aaveRewardApyPct: pu ? Number((pu.earnApy * 100).toFixed(2)) : null,
          return7dPct: pu && pu.covered > 0 ? Number((pu.d7 * 100).toFixed(2)) : null,
          return30dPct: pu && pu.covered > 0 ? Number((pu.d30 * 100).toFixed(2)) : null,
          thinnestPoolUsdc,
        };
      });
      // Tradable first, then smallest gap, then highest Aave reward.
      rows.sort((a, b) => Number(b.tradableNow) - Number(a.tradableNow) || (a.maxGapPct ?? 99) - (b.maxGapPct ?? 99) || (b.aaveRewardApyPct ?? 0) - (a.aaveRewardApyPct ?? 0));
      return { ...marketNow(), note: "Ranked by data, not advice. Past returns are not a forecast.", baskets: rows };
    }
    case "stockport_baskets":
      return BASKETS.map((b) => ({ id: b.id, name: b.name, thesis: b.thesis, legs: b.legs.map((l) => ({ symbol: l.symbol, weightPct: l.weightBps / 100 })) }));
    case "stockport_buy_basket": {
      const a = z.object({ wallet: Addr, basket: z.string(), usdc: Money, slippageBps: Slippage }).parse(args);
      const b = findBasket(a.basket);
      if (!b) throw new PlanError(`Unknown basket "${a.basket}". Use stockport_baskets.`);
      const total = parseUnits(a.usdc, 6);
      if (Number(a.usdc) < MIN_PORT_USDC || Number(a.usdc) > MAX_PORT_USDC) throw new PlanError(`Spend between $${MIN_PORT_USDC} and $${MAX_PORT_USDC}.`);
      const bal = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [a.wallet] });
      if (bal < total) throw new PlanError(`Not enough USDC: the wallet has $${Number(bal) / 1e6}.`);
      const q = await quoteBasketBuy({ legs: b.legs, total, taker: a.wallet, slippageBps: a.slippageBps ?? 100, forced: "aerodrome" });
      const txs: Tx[] = [];
      if (q.approval) {
        const allowance = await publicClient.readContract({ address: q.approval.token, abi: erc20Abi, functionName: "allowance", args: [a.wallet, q.approval.spender] });
        if (allowance < BigInt(q.approval.amount)) {
          const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [q.approval.spender, BigInt(q.approval.amount)] });
          txs.push({ to: q.approval.token, data: withBuilderCode(data), value: "0", chainId: 8453, description: `Approve exactly $${a.usdc} USDC for the swap router` });
        }
      }
      for (const c of q.calls) txs.push({ to: c.to, data: withBuilderCode(c.data), value: "0", chainId: 8453, description: c.label });
      return { ok: true, summary: `Buy ${b.name} with $${a.usdc} USDC. Send the txs in order; quote valid ~30 s.`, legs: q.legs, transactions: txs };
    }
    case "stockport_buy_stock": {
      const a = z.object({ wallet: Addr, stock: z.string(), usdc: Money, slippageBps: Slippage }).parse(args);
      return buildStockBuy({ wallet: a.wallet, symbol: a.stock, usdc: a.usdc, slippageBps: a.slippageBps });
    }
    case "stockport_sell": {
      const a = z.object({ wallet: Addr, stock: z.string().optional(), basket: z.string().optional(), percent: z.number().min(1).max(100).optional(), slippageBps: Slippage }).parse(args);
      return buildAgentSell({ wallet: a.wallet, symbol: a.stock, basket: a.basket, percent: a.percent, slippageBps: a.slippageBps });
    }
    case "stockport_loan": {
      const a = z.object({ wallet: Addr, action: z.enum(["status", "borrow", "topup", "repay"]), stock: z.string().optional(), deposit: z.string().optional(), usdc: z.string().optional() }).parse(args);
      const stock = a.stock ? a.stock.toUpperCase().replace(/C$/, "") + "c" : undefined;
      return buildLoanPlan({ ...a, stock });
    }
    case "stockport_loan_guard": {
      const a = z.object({ wallet: Addr, action: z.enum(["status", "arm", "fund", "withdraw"]), preset: z.string().optional(), usdc: z.string().optional() }).parse(args);
      return buildGuardPlan(a);
    }
    case "stockport_spend": {
      const a = z.object({ wallet: Addr, agent: Addr, payee: Addr, usdc: Money, memo: z.string().max(31).optional() }).parse(args);
      return buildSpendPay(a);
    }
    case "stockport_paid_services":
      return {
        on: X402_ON,
        howToPay: "GET the url. The 402 answer holds the price and payee. An x402 client signs the USDC payment on Base and repeats the request.",
        services: SERVICES.map((s) => ({ id: s.id, name: s.name, description: s.description, usd: s.usd, url: exampleUrl(SITE_URL, s), params: s.params, example: s.example })),
      };
    case "stockport_gap_brief_offer": {
      if (!PAYWALL_ON) return { ok: false, message: "Paying through the Spend Agent isn't switched on yet." };
      const s = SERVICES.find((x) => x.id === (args.service ?? "brief"));
      if (!s) throw new PlanError("Unknown service. Use stockport_paid_services.");
      return paymentRequired(s.tag, s.path, s.description, parseUnits(s.usd, 6));
    }
    case "stockport_stats":
      return getUsage();
    default:
      throw new McpError(-32602, `Unknown tool: ${name}`);
  }
}

class McpError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function handle(m: Rpc, blocked = false) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
  if (m.id === undefined) return undefined; // notification (e.g. notifications/initialized): no reply
  switch (m.method) {
    case "initialize":
      return ok({
        protocolVersion: PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: SERVER,
        instructions: `Read with stockport_markets, stockport_scan, stockport_baskets and stockport_stats. Trading and loan tools return unsigned Base transactions: show them to the owner, or stay inside the limits the owner gave you, then sign with your own wallet and send them in order. Never change to, data or value. Paid data: stockport_paid_services. Full guide: ${SITE_URL}/AGENTS.md`,
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      const args = (m.params?.arguments ?? {}) as Record<string, unknown>;
      // A browser in a blocked region gets no trade txs here either, same rule as /api/swap and /api/bankr.
      // Agents calling from a server are not judged by the server's IP (see the Bankr route).
      if (blocked && ACTION_TOOLS.has(name)) {
        return ok({ content: [{ type: "text", text: "Not available in the US, UK or other restricted regions." }], isError: true });
      }
      if (OPENS_POSITION(name, args) && args.eligible !== true) {
        return ok({ content: [{ type: "text", text: "Not sent: set eligible to true only if the wallet's owner is 18 or older, not a US person, and not in the US, the UK or another restricted region. Ask the owner if you don't know." }], isError: true });
      }
      try {
        const out = await call(name, args);
        return ok({ content: [{ type: "text", text: JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) }], isError: false });
      } catch (e) {
        if (e instanceof McpError) return fail(e.code, e.message);
        const msg =
          e instanceof z.ZodError
            ? "Bad arguments: " + e.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")
            : e instanceof PlanError
              ? e.message
              : e instanceof RouteError
                ? String(e.body.message ?? e.body.error)
                : logAndMask("mcp", e, errText(e).slice(0, 120));
        return ok({ content: [{ type: "text", text: msg }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${m.method}`);
  }
}

/** Buying stocks or borrowing against them needs the owner's eligibility stated. Selling, repaying and protecting never do. */
const OPENS_POSITION = (name: string, a: Record<string, unknown>) =>
  name === "stockport_buy_basket" || name === "stockport_buy_stock" || (name === "stockport_loan" && (a.action === "borrow" || a.action === "topup"));
const ACTION_TOOLS = new Set(["stockport_buy_basket", "stockport_buy_stock", "stockport_sell", "stockport_loan", "stockport_loan_guard", "stockport_spend"]);

export async function POST(req: NextRequest) {
  const blocked = blockedBrowser(req.headers);
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: CORS });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.slice(0, 20).map((m) => handle(m as Rpc, blocked)))).filter(Boolean);
    return out.length ? NextResponse.json(out, { headers: CORS }) : new NextResponse(null, { status: 202, headers: CORS });
  }
  const out = await handle(body as Rpc, blocked);
  return out ? NextResponse.json(out, { headers: CORS }) : new NextResponse(null, { status: 202, headers: CORS });
}

/** No server-to-client stream: this server only answers requests. */
export function GET() {
  return NextResponse.json({ name: SERVER.title, mcp: "POST JSON-RPC here (Streamable HTTP)", tools: TOOLS.map((t) => t.name) }, { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "POST, GET, OPTIONS" } });
}
