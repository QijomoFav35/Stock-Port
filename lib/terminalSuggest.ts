/**
 * Instant suggestions for the terminal tray, without any AI: built from the page you are on, whether US markets are
 * open, what your wallet holds (stocks, basket vault, loan), and what you are typing. The Groq suggestions in
 * /api/terminal/suggest are added on top when they answer in time.
 */
import { erc20Abi, getAddress, isAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { BASKETS, UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { marketClosed } from "@/lib/marketClock";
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
  const out: string[] = [];
  const w = ctx.wallet;
  const tick = (s: string) => s.replace(/c$/, "");

  if (w?.heldBaskets.length) for (const b of w.heldBaskets) out.push(`Sell 50% of my ${b}`);
  if (w?.hasLoan) out.push("How safe is my loan?", "Turn on Loan Guard");
  if (w && w.held.length) out.push("Show my portfolio");
  if (w && w.usdc >= 5) out.push(`Buy $${Math.min(25, Math.floor(w.usdc))} of Big 7`);

  if (ctx.path.startsWith("/borrow")) out.push("Borrow against NVDA", "What's my liquidation price?");
  else if (ctx.path.startsWith("/markets")) out.push("Top movers today", "How's the market today?");
  else if (ctx.path.startsWith("/baskets")) out.push("Buy $20 of Big 7", "Buy $10 of AI Bubble");
  else if (ctx.path.startsWith("/dashboard")) out.push("Show my portfolio", "Swap 5 USDC to ETH for gas");

  out.push(ctx.closed ? "Why do prices still move when the market is closed?" : "Top movers today");
  out.push("Buy $20 of Big 7", "How do I borrow without selling?", "What is a tokenized stock?");
  for (const s of UNIVERSE.slice(0, 7)) out.push(`Sell all ${tick(s)}`);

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
  closed: marketClosed(Date.now()),
  wallet: await walletSummary(wallet).catch(() => undefined),
});
