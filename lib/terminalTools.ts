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

export type TerminalRow = { label: string; value: string; delta?: number; sub?: string };
export type TerminalAction =
  | { kind: "buy"; basketId: string; name: string; usd: number }
  | { kind: "sell"; basketId?: string; symbol?: string; name: string; pctBps: number }
  | { kind: "swap"; from: "ETH" | "USDC"; amount: string }
  | { kind: "link"; label: string; href: string; note: string };
export type TerminalBlock = { text?: string; title?: string; rows?: TerminalRow[]; action?: TerminalAction };

const money = (x: number) =>
  "$" + x.toLocaleString("en-US", { minimumFractionDigits: x < 1000 ? 2 : 0, maximumFractionDigits: x < 1000 ? 2 : 0 });
const tick = (s: string) => s.replace(/c$/, "");

/** What the assistant can name, for its instructions. */
export const NAMES = `Baskets: ${BASKETS.map((b) => b.name).join(", ")}. Stocks: ${UNIVERSE.map(tick).join(" ")}.`;

// ------------------------------------------------------------------ name lookup

const BASKET_WORDS: [RegExp, string][] = [
  [/\b(big ?7|big seven|mag ?7|magnificent ?7|magnificent seven)\b/i, "big7"],
  [/\bai ?bubble\b/i, "ai-bubble"],
  [/\bipo ?szn\b|\bipo season\b/i, "ipo-szn"],
  [/\bport ?elon\b|\belon\b/i, "port-elon"],
  [/\bcrypto ?(port|bros)\b/i, "crypto-bros"],
  [/\bchips? ?port\b/i, "chip-port"],
  [/\bcloud ?port\b/i, "cloud-port"],
];

/** A basket named in free text, by id, name or a common nickname. */
export function basketFromText(text: string): Basket | undefined {
  const t = text.toLowerCase();
  for (const [re, id] of BASKET_WORDS) if (re.test(t)) return findBasket(id);
  return BASKETS.find((b) => t.includes(b.name.toLowerCase()) || t.includes(b.id));
}

/** A stock in our universe named in free text: "nvda", "NVDAc", "nvidia" is not matched (tickers only). */
export function symbolFromText(text: string): string | undefined {
  const words = text.toUpperCase().match(/[A-Z]{2,6}C?/g) ?? [];
  // "now" is a word first and ServiceNow's ticker second: only NOW in capitals inside a normal sentence, NOWc or the name count.
  const now = /\bnowc\b|\bservice ?now\b/i.test(text) || (/\bNOW\b/.test(text) && /[a-z]/.test(text));
  for (const w of words) {
    if ((w === "NOW" || w === "NOWC") && !now) continue;
    const hit = UNIVERSE.find((u) => u.toUpperCase() === w || u.toUpperCase() === w + "C");
    if (hit) return hit;
  }
  return /\bservice ?now\b/i.test(text) ? "NOWc" : undefined;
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

export function buildSellAction(a: { basket?: string; symbol?: string; percent?: number }): TerminalBlock {
  const pct = a.percent === undefined ? 100 : Number(a.percent);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return { text: "How much of it? Say a percent, like 25%, 50% or all." };
  const pctBps = Math.round(pct * 100);
  const sym = a.symbol ? symbolFromText(a.symbol) : undefined;
  if (sym) return { action: { kind: "sell", symbol: sym, name: tick(sym), pctBps } };
  const b = a.basket ? findBasket(a.basket) ?? basketFromText(a.basket) : undefined;
  if (b) return { action: { kind: "sell", basketId: b.id, name: b.name, pctBps } };
  return { text: "Sell which basket or stock?" };
}

export function buildTokenSwapAction(a: { from?: string; amount?: number }): TerminalBlock {
  const from = String(a.from ?? "").toUpperCase();
  if (from !== "ETH" && from !== "USDC") return { text: "Swap from ETH or from USDC?" };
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
      description: "Prepare a basket buy for the user to review and sign. Only when the user asks to buy.",
      parameters: { type: "object", properties: { basket: { type: "string", description: "Basket name or id" }, usd: { type: "number", description: "USDC to spend" } }, required: ["basket", "usd"] },
    },
  },
  {
    type: "function",
    function: {
      name: "sell",
      description: "Prepare a sale to USDC for the user to review and sign. Only when the user asks to sell.",
      parameters: {
        type: "object",
        properties: { basket: { type: "string" }, symbol: { type: "string", description: "Stock ticker like NVDA" }, percent: { type: "number", description: "1 to 100, default 100" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "swap_eth_usdc",
      description: "Prepare an ETH<->USDC swap on Base for the user to review and sign.",
      parameters: { type: "object", properties: { from: { type: "string", enum: ["ETH", "USDC"] }, amount: { type: "number" } }, required: ["from", "amount"] },
    },
  },
  { type: "function", function: { name: "open_borrow", description: "Open the Borrow page, optionally for one stock.", parameters: { type: "object", properties: { symbol: { type: "string" } } } } },
  { type: "function", function: { name: "open_loan_guard", description: "Open Loan Guard setup." } },
] as const;

/** Runs one AI tool call. Unknown tools and bad arguments come back as plain text, never as an action. */
export async function runTool(name: string, rawArgs: string, wallet?: string): Promise<TerminalBlock[]> {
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
      return [buildSellAction({ basket: s("basket"), symbol: s("symbol"), percent: n("percent") })];
    case "swap_eth_usdc":
      return [buildTokenSwapAction({ from: s("from"), amount: n("amount") })];
    case "open_borrow":
      return [buildLoanAction({ symbol: s("symbol") })];
    case "open_loan_guard":
      return [buildGuardAction()];
    default:
      return [{ text: "I can't do that here." }];
  }
}

// ------------------------------------------------------------------ fast path (no AI)

const amountIn = (t: string) => {
  const m = t.match(/\$\s?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?(?:usd|usdc|dollars?|bucks)\b/i);
  return m ? Number(m[1] ?? m[2]) : undefined;
};
const percentIn = (t: string) => {
  if (/\b(all|everything|max|100 ?%)\b/i.test(t)) return 100;
  if (/\bhalf\b/i.test(t)) return 50;
  const m = t.match(/(\d+(?:\.\d+)?)\s?%/);
  return m ? Number(m[1]) : undefined;
};

/** Common requests answered without any AI call. Undefined when the request needs the AI. */
export async function parseIntent(q: string, wallet?: string): Promise<TerminalBlock[] | undefined> {
  const t = q.trim().toLowerCase();
  if (!t) return undefined;
  if (/^(buy|get|invest|put|port)\b/.test(t)) {
    const b = basketFromText(t);
    const usd = amountIn(t);
    if (b && usd !== undefined) return [buildBuyAction({ basket: b.id, usd })];
  }
  if (/^sell\b/.test(t)) {
    const b = basketFromText(t);
    const sym = b ? undefined : symbolFromText(q);
    if (b || sym) return [buildSellAction({ basket: b?.id, symbol: sym, percent: percentIn(t) })];
  }
  const swap = t.match(/^(?:swap|convert|change)\s+(\d+(?:\.\d+)?)\s*(eth|usdc)\b/);
  if (swap) return [buildTokenSwapAction({ from: swap[2], amount: Number(swap[1]) })];
  if (/^(my )?(portfolio|holdings|positions|balance|bag)$|^what do i (own|hold|have)\??$|^show (me )?my (portfolio|holdings|stocks)$/.test(t)) {
    return getPortfolioSnapshot(wallet);
  }
  if (/^(markets?|prices|market (today|now)|how('s| is) the market( doing)?( today)?\??|top movers|movers)$/.test(t)) return getMarketsSnapshot();
  if (/^(loan guard|turn on loan guard|set up loan guard|protect my loan)$/.test(t)) return [buildGuardAction()];
  if (/^borrow\b/.test(t)) return [buildLoanAction({ symbol: symbolFromText(q) })];
  return undefined;
}
