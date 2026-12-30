/**
 * Instant suggestions for the terminal tray, without any AI: built from the page you are on, whether US markets are
 * open, what your wallet holds (stocks, basket vault, loan), and what you are typing. The Groq suggestions in
 * /api/terminal/suggest are added on top when they answer in time.
 */
import { erc20Abi, getAddress, isAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { BASKETS, UNIVERSE } from "@/lib/baskets";
import { BUYS, ordering } from "@/lib/promptIdeas";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { marketNow } from "@/lib/marketSession";
import { BASKET_VAULT, basketVaultAbi } from "@/lib/basketVault";
import { AAVE_SPOKE, RAY, VALUE_SCALE, spokeAbi } from "@/lib/aave";
import { USDC_BASE } from "@/lib/constants";

export type WalletSummary = { held: string[]; heldBaskets: string[]; hasLoan: boolean; usdc: number };
export type SuggestContext = { path: string; closed: boolean; wallet?: WalletSummary };

const cache = new Map<string, { at: number; s: WalletSummary }>();

/** What a wallet holds, cached 30 seconds per address. */
export async function walletSummary(wallet?: string): Promise<WalletSummary | undefined> {
  if (!wallet || !isAddress(wallet)) return undefined;
  const w = getAddress(wallet) as Address;
  const hit = cache.get(w);
  if (hit && Date.now() - hit.at < 30_000) return hit.s;
  const all = await listTokenizedStocks().catch(() => []);
  const list = all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol));
  const [bals, vault, usdc, acct] = await Promise.all([
    Promise.all(list.map((t) => publicClient.readContract({ address: getAddress(t.contract_address), abi: erc20Abi, functionName: "balanceOf", args: [w] }).catch(() => 0n))),
    Promise.all(
      list.map((t) =>
        BASKET_VAULT
          ? publicClient.readContract({ address: BASKET_VAULT, abi: basketVaultAbi, functionName: "balanceOf", args: [w, getAddress(t.contract_address)] }).catch(() => 0n)
          : Promise.resolve(0n),
      ),
    ),
    publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [w] }).catch(() => 0n),
    publicClient.readContract({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [w] }).catch(() => undefined),
  ]);
  const held = list.filter((_, i) => bals[i] + vault[i] > 0n).map((t) => t.symbol);
  const heldBaskets = BASKETS.filter((b) => b.legs.filter((l) => held.includes(l.symbol)).length >= Math.ceil(b.legs.length / 2)).map((b) => b.name);
  const debt = acct ? Number(acct[4]) / RAY / VALUE_SCALE : 0;
  const s: WalletSummary = { held, heldBaskets, hasLoan: debt > 0.01, usdc: Number(usdc) / 1e6 };
  cache.set(w, { at: Date.now(), s });
  if (cache.size > 5000) cache.clear();
  return s;
}

/** Suggestions for this context, filtered by what is typed. At most `max`. */
export function localSuggestions(q: string, ctx: SuggestContext, max = 6): string[] {
  const t0 = q.trim();
  // The empty box has its own lines (lib/promptIdeas.ts).
  if (!t0) return [];
  const out: string[] = [];
  const w = ctx.wallet;
  const tick = (s: string) => s.replace(/c$/, "");

  // Orders only finish what someone started to type. They are never offered.
  const order = ordering(t0);
  if (order && w?.heldBaskets.length) for (const b of w.heldBaskets) out.push(`Sell 50% of my ${b}`);
  if (w?.hasLoan) out.push("How safe is my loan?", "Turn on Loan Guard");
  if (w && w.held.length) out.push("Show my portfolio");
  if (order && w && w.usdc >= 5) out.push(`Buy $${Math.min(25, Math.floor(w.usdc))} of Chip Port`);

  if (ctx.path.startsWith("/borrow")) out.push("Borrow against NVDA", "What's my liquidation price?");
  else if (ctx.path.startsWith("/markets")) out.push("Top movers today", "How's the market today?");
  else if (ctx.path.startsWith("/dashboard")) out.push("Show my portfolio", "Swap 5 USDC to ETH for gas");

  out.push(ctx.closed ? "Why do prices still move when the market is closed?" : "Top movers today");
  out.push("How do I borrow without selling?", ...(order ? BUYS : []), "What is a tokenized stock?");
  if (order) for (const s of UNIVERSE) out.push(`Sell all ${tick(s)}`);

  const t = q.trim().toLowerCase();
  const uniq = [...new Set(out)];
  if (!t) return uniq.slice(0, max);
  const words = t.split(/\s+/);
  const scored = uniq
    .map((s) => {
      const l = s.toLowerCase();
      const score = l.startsWith(t) ? 3 : words.every((x) => l.includes(x)) ? 2 : words.some((x) => x.length > 2 && l.includes(x)) ? 1 : 0;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.map((x) => x.s).slice(0, max);
}

export const suggestContext = async (path: string, wallet?: string): Promise<SuggestContext> => ({
  path: path.slice(0, 60),
  closed: marketNow().marketClosed,
  wallet: await walletSummary(wallet).catch(() => undefined),
});

/**
 * Up to three next steps shown under an answer, picked from what was just asked and answered and what the wallet
 * holds. Product actions only, never an AI call.
 */
export function followUps(
  blocks: { text?: string; title?: string; rows?: unknown[]; action?: { kind: string; name?: string; label?: string; href?: string } }[],
  question: string,
  w?: WalletSummary,
): string[] {
  const out: string[] = [];
  const a = blocks.find((b) => b.action)?.action;
  const titles = blocks.map((b) => b.title ?? "").join(" ").toLowerCase();
  const text = `${question} ${blocks.map((b) => b.text ?? "").join(" ")}`.toLowerCase();

  if (a?.kind === "buy") out.push("Show my portfolio", "Top movers today");
  else if (a?.kind === "sell") out.push("Show my portfolio", "How does borrowing work?", "Top movers today");
  else if (a?.kind === "swap") out.push("Show my portfolio", "How does borrowing work?");
  else if (a?.kind === "link" && a.href?.includes("guard")) out.push("How safe is my loan?", "Show my portfolio");
  else if (a?.kind === "link") out.push("Turn on Loan Guard", "How does borrowing work?", "Show my portfolio");
  else if (titles.includes("portfolio")) {
    if (w?.hasLoan) out.push("Turn on Loan Guard");
    else if (w?.held.length) out.push("How does borrowing work?");
    out.push("Top movers today", "How does borrowing work?");
  } else if (titles.includes("stocks · 24h")) out.push("How does borrowing work?", "Show my portfolio");
  else if (/borrow|loan|liquidat|health|collateral/.test(text)) out.push(w?.hasLoan ? "How safe is my loan?" : "How do I borrow without selling?", "Turn on Loan Guard", "Show my portfolio");
  else if (/basket|big 7|ai bubble|ipo|tokeni[sz]ed|stock/.test(text)) out.push("How does borrowing work?", "Top movers today", "Show my portfolio");
  else out.push("Show my portfolio", "Top movers today", "How does borrowing work?");

  const q = question.trim().toLowerCase();
  return [...new Set(out.filter((s): s is string => !!s && s.toLowerCase() !== q))].slice(0, 3);
}
