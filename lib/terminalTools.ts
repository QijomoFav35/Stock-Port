/**
 * The only things the Stock Port terminal's AI can do. Each tool is deterministic: it reads live data or turns a
 * request into a checked intent. No tool returns calldata, addresses to send to, or slippage: an action is a plain
 * intent ({ buy Big 7 for $20 }) that the browser carries out with the app's own hooks (usePortBundle, useSell,
 * useTokenSwap), which build and check every call with lib/txGuard.ts before the wallet opens.
 *
 * The same functions back the free fast path (parseIntent): common requests never reach an AI at all.
 */
import { erc20Abi, formatUnits, getAddress, isAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { BASKETS, UNIVERSE, findBasket, type Basket } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { getLeaderboard } from "@/lib/leaderboard";
import { getSafetyScore } from "@/lib/loanSafety";
import { marketNow } from "@/lib/marketSession";
import { USDC_BASE, MIN_PORT_USDC, MAX_PORT_USDC } from "@/lib/constants";
import { BASKET_VAULT, basketVaultAbi } from "@/lib/basketVault";
import { companyName } from "@/lib/companies";
import { BASKET_WORDS, doubt, howMuch, named, readOrder } from "@/lib/orderText";

export type HeldStock = { symbol: string; name: string; address: string; decimals: number; nav: number };
export type TerminalRow = { label: string; value: string; delta?: number; sub?: string };
export type TerminalAction =
  | { kind: "buy"; basketId: string; name: string; usd: number }
  /** Exactly one of `pctBps` (a part of it) and `usd` (dollars of it). `stocks` is what the browser needs to turn dollars into a share. */
  | { kind: "sell"; basketId?: string; symbol?: string; name: string; pctBps?: number; usd?: number; stocks?: Record<string, HeldStock> }
  | { kind: "swap"; from: "ETH" | "USDC"; amount: string }
  | { kind: "link"; label: string; href: string; note: string };
export type TerminalBlock = { text?: string; title?: string; rows?: TerminalRow[]; action?: TerminalAction };

const money = (x: number) =>
  "$" + x.toLocaleString("en-US", { minimumFractionDigits: x < 1000 ? 2 : 0, maximumFractionDigits: x < 1000 ? 2 : 0 });
const tick = (s: string) => s.replace(/c$/, "");

/** What the assistant can name, for its instructions. */
export const NAMES = `Baskets: ${BASKETS.map((b) => b.name).join(", ")}. Stocks: ${UNIVERSE.map(tick).join(" ")}.`;

// ------------------------------------------------------------------ name lookup

/** A basket named in free text, by id, name or a common nickname. */
export function basketFromText(text: string): Basket | undefined {
  const t = text.toLowerCase();
  for (const [re, id] of BASKET_WORDS) if (re.test(t)) return findBasket(id);
  return BASKETS.find((b) => t.includes(b.name.toLowerCase()) || t.includes(b.id));
}

/** The first stock of ours named in free text, by ticker or company: "nvda", "NVDAc", "Nvidia". */
export function symbolFromText(text: string): string | undefined {
  const t = named(text).find((x) => "symbol" in x);
  return t && "symbol" in t ? t.symbol : undefined;
}

// ------------------------------------------------------------------ read tools

/** Prices (Chainlink reference) and 24h moves for every stock, plus each basket's 24h move. */
export async function getMarketsSnapshot(): Promise<TerminalBlock[]> {
  const [all, board] = await Promise.all([listTokenizedStocks().catch(() => []), getLeaderboard().catch(() => undefined)]);
  const bySym = new Map(all.map((t) => [t.symbol, t]));
  const d1 = new Map((board?.stocks ?? []).map((s) => [s.symbol, s.d1]));
  const stocks: TerminalRow[] = UNIVERSE.map((s) => {
    const p = bySym.get(s)?.nav_price;
    const d = d1.get(s);
    return { label: tick(s), value: p ? money(p) : "–", delta: Number.isFinite(d) ? d : undefined };
  });
  const baskets: TerminalRow[] = (board?.baskets ?? []).map((b) => ({ label: b.name, value: "", delta: Number.isFinite(b.d1) ? b.d1 : undefined }));
  const m = marketNow();
  return [
    { title: "Stocks · 24h", rows: stocks },
    ...(baskets.length ? [{ title: "Baskets · 24h", rows: baskets }] : []),
    {
      text: !m.marketClosed
        ? "US markets are open."
        : m.navFrozen
          ? "US markets are closed, so reference prices are frozen until the next open. Stocks still trade on Base."
          : "US markets are closed right now. Stocks still trade on Base.",
    },
  ];
}

/** What a wallet holds: stocks in the wallet and in the basket vault, USDC, and any loan. */
export async function getPortfolioSnapshot(wallet?: string): Promise<TerminalBlock[]> {
  if (!wallet || !isAddress(wallet)) return [{ text: "Connect your wallet and I'll show what you hold." }];
  const w = getAddress(wallet) as Address;
  const all = await listTokenizedStocks().catch(() => []);
  const list = all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
  const [walletBals, vaultBals, usdc, safety] = await Promise.all([
    Promise.all(list.map((t) => publicClient.readContract({ address: getAddress(t.contract_address), abi: erc20Abi, functionName: "balanceOf", args: [w] }).catch(() => 0n))),
    Promise.all(
      list.map((t) =>
        BASKET_VAULT
          ? publicClient.readContract({ address: BASKET_VAULT, abi: basketVaultAbi, functionName: "balanceOf", args: [w, getAddress(t.contract_address)] }).catch(() => 0n)
          : Promise.resolve(0n),
      ),
    ),
    publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [w] }).catch(() => 0n),
    getSafetyScore(w).catch(() => undefined),
  ]);
  const rows: TerminalRow[] = [];
  let total = 0;
  list.forEach((t, i) => {
    const raw = walletBals[i] + vaultBals[i];
    if (raw === 0n) return;
    const qty = Number(formatUnits(raw, t.decimals));
    const value = qty * (t.nav_price ?? 0);
    total += value;
    rows.push({ label: tick(t.symbol), value: t.nav_price ? money(value) : "–", sub: `${qty.toLocaleString("en-US", { maximumSignificantDigits: 4 })}${vaultBals[i] > 0n ? " · part in vault" : ""}` });
  });
  rows.sort((a, b) => Number(b.value.replace(/[$,–]/g, "") || 0) - Number(a.value.replace(/[$,–]/g, "") || 0));
  const u = Number(formatUnits(usdc, 6));
  rows.push({ label: "USDC", value: money(u) });
  total += u;
  const blocks: TerminalBlock[] = [{ title: `Your portfolio · ${money(total)}`, rows }];
  if (safety && safety.debtUsd > 0) {
    blocks.push({
      title: "Loan",
      rows: [
        { label: "Borrowed", value: money(safety.debtUsd) },
        { label: "Health", value: safety.health !== null ? safety.health.toFixed(2) : "–", sub: safety.guardArmed ? "Loan Guard on" : "Loan Guard off" },
      ],
    });
  }
  return blocks;
}

// ------------------------------------------------------------------ action tools (intents only)

export function buildBuyAction(a: { basket?: string; usd?: number }): TerminalBlock {
  const b = a.basket ? findBasket(a.basket) ?? basketFromText(a.basket) : undefined;
  if (!b) return { text: `Which basket? ${BASKETS.map((x) => x.name).join(", ")}.` };
  const usd = Number(a.usd);
  if (!Number.isFinite(usd) || usd < MIN_PORT_USDC || usd > MAX_PORT_USDC) {
    return { text: `How much? Between $${MIN_PORT_USDC} and $${MAX_PORT_USDC} per buy.` };
  }
  return { action: { kind: "buy", basketId: b.id, name: b.name, usd: Math.round(usd * 100) / 100 } };
}

/** One stock is bought on its own page. */
const buyStockLink = (symbol: string): TerminalBlock => ({
  action: { kind: "link", label: `Buy ${tick(symbol)}`, href: `/stocks/${symbol.toLowerCase()}`, note: `Buy ${companyName(symbol)} on its own page, from $${MIN_PORT_USDC}.` },
});

/** A sale needs a size: a percent or dollars, never a default. */
export async function buildSellAction(a: { basket?: string; symbol?: string; percent?: number; usd?: number }): Promise<TerminalBlock> {
  const sym = a.symbol ? symbolFromText(a.symbol) : undefined;
  const b = !sym && a.basket ? findBasket(a.basket) ?? basketFromText(a.basket) : undefined;
  if (!sym && !b) return { text: "Sell which basket or stock?" };
  const what = sym ? { symbol: sym, name: tick(sym) } : { basketId: b!.id, name: b!.name };
  if ((a.percent === undefined) === (a.usd === undefined)) return { text: howMuch(what.name) };
  if (a.percent !== undefined) {
    if (!Number.isFinite(a.percent) || a.percent <= 0 || a.percent > 100) return { text: howMuch(what.name) };
    return { action: { kind: "sell", ...what, pctBps: Math.round(a.percent * 100) } };
  }
  const usd = Math.round(Number(a.usd) * 100) / 100;
  if (!Number.isFinite(usd) || usd <= 0) return { text: howMuch(what.name) };
  const list = await listTokenizedStocks().catch(() => []);
  const legs = sym ? [sym] : b!.legs.map((l) => l.symbol);
  const stocks: Record<string, HeldStock> = {};
  for (const s of legs) {
    const t = list.find((x) => x.symbol === s);
    if (!t?.nav_price) return { text: `Prices aren't loading right now. Say a percent of your ${what.name}, like 50%.` };
    stocks[s] = { symbol: s, name: t.name, address: t.contract_address, decimals: t.decimals, nav: t.nav_price };
  }
  return { action: { kind: "sell", ...what, usd, stocks } };
}

export function buildTokenSwapAction(a: { from?: string; to?: string; amount?: number }): TerminalBlock {
  const from = String(a.from ?? "").toUpperCase();
  if (from !== "ETH" && from !== "USDC") return { text: "Swap from ETH or from USDC?" };
  if (a.to && a.to.toUpperCase() !== (from === "ETH" ? "USDC" : "ETH")) return { text: "Here I can only swap between ETH and USDC." };
  const amount = Number(a.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > (from === "ETH" ? 1 : 2000)) {
    return { text: from === "ETH" ? "How much ETH? Up to 1 ETH here." : "How much USDC? Up to $2,000 here." };
  }
  return { action: { kind: "swap", from, amount: String(amount) } };
}

export function buildLoanAction(a: { symbol?: string }): TerminalBlock {
  const sym = a.symbol ? symbolFromText(a.symbol) : undefined;
  return {
    action: {
      kind: "link",
      label: sym ? `Borrow against ${tick(sym)}` : "Borrow USDC",
      href: sym ? `/borrow?stock=${sym}` : "/borrow",
      note: "Borrowing has its own safety steps (health, liquidation price, Loan Guard), so it opens on the Borrow page.",
    },
  };
}

export function buildGuardAction(): TerminalBlock {
  return {
    action: { kind: "link", label: "Set up Loan Guard", href: "/protect#guard", note: "Loan Guard repays part of your loan from a USDC reserve before Aave would liquidate you." },
  };
}

// ------------------------------------------------------------------ AI tool schema

export const TOOL_SCHEMAS = [
  { type: "function", function: { name: "get_markets", description: "Live stock prices (Chainlink reference) and 24h moves for stocks and baskets." } },
  { type: "function", function: { name: "get_portfolio", description: "What the connected wallet holds: stocks (wallet and basket vault), USDC and any loan." } },
  {
    type: "function",
    function: {
      name: "buy_basket",
      description: "Prepare a basket buy for the user to review and sign. Only when the user asks to buy. Never pick a basket or an amount the user didn't name.",
      parameters: { type: "object", properties: { basket: { type: "string", description: "Basket name or id" }, usd: { type: "number", description: "USDC to spend" } }, required: ["basket", "usd"] },
    },
  },
  {
    type: "function",
    function: {
      name: "sell",
      description: "Prepare a sale to USDC for the user to review and sign. Only when the user asks to sell. Give percent or usd, whichever the user said. If they gave neither, leave both out and they will be asked.",
      parameters: {
        type: "object",
        properties: { basket: { type: "string" }, symbol: { type: "string", description: "Stock ticker like NVDA" }, percent: { type: "number", description: "Part of the holding, 1 to 100. 100 only if the user said all." }, usd: { type: "number", description: "Dollars to sell" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "swap_eth_usdc",
      description: "Prepare an ETH<->USDC swap on Base for the user to review and sign.",
      parameters: { type: "object", properties: { from: { type: "string", enum: ["ETH", "USDC"] }, to: { type: "string", description: "The token the user wants" }, amount: { type: "number" } }, required: ["from", "to", "amount"] },
    },
  },
  { type: "function", function: { name: "open_borrow", description: "Open the Borrow page, optionally for one stock.", parameters: { type: "object", properties: { symbol: { type: "string" } } } } },
  { type: "function", function: { name: "open_loan_guard", description: "Open Loan Guard setup." } },
] as const;

/** What the person typed, oldest first, and whether they write 1.5 as 1,5. */
export type Said = { texts: string[]; comma: boolean };

/** Runs one AI tool call. A trade that the person's own words don't back becomes a question (lib/orderText.ts). */
export async function runTool(name: string, rawArgs: string, wallet: string | undefined, said: Said): Promise<TerminalBlock[]> {
  const blocks = await callTool(name, rawArgs, wallet);
  const last = said.texts[said.texts.length - 1] ?? "";
  return blocks.map((b) => {
    if (!b.action || b.action.kind === "link") return b;
    const why = doubt(b.action, said.texts, said.comma);
    const sym = why && b.action.kind === "buy" ? symbolFromText(last) : undefined;
    return sym ? buyStockLink(sym) : why ? { text: why } : b;
  });
}

/** Unknown tools and bad arguments come back as plain text, never as an action. */
async function callTool(name: string, rawArgs: string, wallet?: string): Promise<TerminalBlock[]> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return [{ text: "I couldn't read that request. Try rephrasing." }];
  }
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).slice(0, 40) : undefined);
  const n = (k: string) => (typeof args[k] === "number" ? (args[k] as number) : typeof args[k] === "string" ? Number(args[k]) : undefined);
  switch (name) {
    case "get_markets":
      return getMarketsSnapshot();
    case "get_portfolio":
      return getPortfolioSnapshot(wallet);
    case "buy_basket":
      return [buildBuyAction({ basket: s("basket"), usd: n("usd") })];
    case "sell":
      return [await buildSellAction({ basket: s("basket"), symbol: s("symbol"), percent: n("percent"), usd: n("usd") })];
    case "swap_eth_usdc":
      return [buildTokenSwapAction({ from: s("from"), to: s("to"), amount: n("amount") })];
    case "open_borrow":
      return [buildLoanAction({ symbol: s("symbol") })];
    case "open_loan_guard":
      return [buildGuardAction()];
    default:
      return [{ text: "I can't do that here." }];
  }
}

// ------------------------------------------------------------------ fast path (no AI)

/** Common requests answered without any AI call. Undefined when the request needs the AI. */
export async function parseIntent(q: string, wallet?: string, comma = false): Promise<TerminalBlock[] | undefined> {
  const t = q.trim().toLowerCase();
  if (!t) return undefined;
  const o = readOrder(q, comma);
  if (o?.kind === "buy") return ["symbol" in o.target ? buyStockLink(o.target.symbol) : buildBuyAction({ basket: o.target.basketId, usd: o.usd })];
  if (o?.kind === "sell") {
    const what = "symbol" in o.target ? { symbol: o.target.symbol } : { basket: o.target.basketId };
    const size = !o.size ? {} : "usd" in o.size ? { usd: o.size.usd } : { percent: o.size.pctBps / 100 };
    return [await buildSellAction({ ...what, ...size })];
  }
  if (o?.kind === "swap") return [buildTokenSwapAction(o)];
  if (/^(my )?(portfolio|holdings|positions|balance|bag)$|^what do i (own|hold|have)\??$|^show (me )?my (portfolio|holdings|stocks)$/.test(t)) {
    return getPortfolioSnapshot(wallet);
  }
  if (/^(markets?|prices|market (today|now)|how('s| is) the market( doing)?( today)?\??|top movers|movers)$/.test(t)) return getMarketsSnapshot();
  if (/^(loan guard|turn on loan guard|set up loan guard|protect my loan)$/.test(t)) return [buildGuardAction()];
  if (/^borrow\b/.test(t)) return [buildLoanAction({ symbol: symbolFromText(q) })];
  return undefined;
}
