/**
 * Who may use the Stock Port Terminal, and how much.
 *
 * The terminal calls paid AI APIs, so it is for Stock Port users, not anonymous visitors:
 *  1. Connect a wallet (or create one with Privy email sign-in).
 *  2. Sign a free message once (no gas) that proves the wallet is yours. Without this anyone could send someone
 *     else's address.
 *  3. Hold at least $1 on Base (USDC plus stocks at reference price, basket vault included).
 * The server then sets an HttpOnly cookie for 24 hours. Each wallet gets a daily number of AI answers; quick requests
 * (the fast path) don't count. General questions are answered once and shared from a cache for 30 minutes.
 *
 * Env: TERMINAL_SECRET (any long random string) signs the cookie. Without it a random secret is made at boot, so
 * everyone simply signs in again after a deploy. TERMINAL_DAILY_AI (default 40).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { erc20Abi, formatUnits, getAddress, isAddress, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { USDC_BASE } from "@/lib/constants";
import { BASKET_VAULT, basketVaultAbi } from "@/lib/basketVault";
import { signInMessage } from "@/lib/terminalBus";

export const SESSION_COOKIE = "sp_term";
const SESSION_MS = 24 * 3600 * 1000;
export const MIN_BALANCE_USD = 1;
export const DAILY_AI = Number(process.env.TERMINAL_DAILY_AI || 40);

const g = globalThis as unknown as { __spTermSecret?: string; __spTermUse?: Map<string, { day: string; n: number }>; __spTermCache?: Map<string, { at: number; v: unknown }> };
const secret = () => process.env.TERMINAL_SECRET || (g.__spTermSecret ??= randomBytes(32).toString("hex"));
const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");

/** Checks the signature, its age and the $1 minimum. Returns the cookie value, or a reason it was refused. */
export async function startSession(p: { wallet: string; issuedAt: string; nonce: string; signature: string }): Promise<{ cookie: string } | { error: string }> {
  if (!isAddress(p.wallet) || !/^[a-zA-Z0-9]{8,40}$/.test(p.nonce)) return { error: "Bad sign-in request." };
  const at = Date.parse(p.issuedAt);
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 10 * 60_000) return { error: "That sign-in expired. Try again." };
  const wallet = getAddress(p.wallet) as Address;
  // verifyMessage also handles smart wallets (ERC-1271 / ERC-6492), like Base Account and Privy smart wallets.
  const ok = await publicClient
    .verifyMessage({ address: wallet, message: signInMessage(p.wallet, p.issuedAt, p.nonce), signature: p.signature as Hex })
    .catch(() => false);
  if (!ok) return { error: "The signature didn't match this wallet." };
  const usd = await balanceUsd(wallet).catch(() => 0);
  if (usd < MIN_BALANCE_USD) return { error: `The terminal needs at least $${MIN_BALANCE_USD} on Base in this wallet (USDC or stocks). Add a little USDC and try again.` };
  const body = `${wallet}.${Date.now() + SESSION_MS}`;
  return { cookie: `${body}.${sign(body)}` };
}

/** The wallet a valid cookie belongs to, else undefined. */
export function sessionWallet(cookie?: string): Address | undefined {
  if (!cookie) return undefined;
  const parts = cookie.split(".");
  if (parts.length !== 3) return undefined;
  const [wallet, exp, mac] = parts;
  const want = sign(`${wallet}.${exp}`);
  if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return undefined;
  if (!(Number(exp) > Date.now()) || !isAddress(wallet)) return undefined;
  return getAddress(wallet) as Address;
}

/** USDC plus stocks at reference price, wallet and basket vault together. */
async function balanceUsd(w: Address): Promise<number> {
  const usdc = Number(formatUnits(await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [w] }), 6));
  if (usdc >= MIN_BALANCE_USD) return usdc;
  const all = await listTokenizedStocks().catch(() => []);
  const list = all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol) && t.nav_price);
  const vals = await Promise.all(
    list.map(async (t) => {
      const token = getAddress(t.contract_address);
      const [a, b] = await Promise.all([
        publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [w] }).catch(() => 0n),
        BASKET_VAULT ? publicClient.readContract({ address: BASKET_VAULT, abi: basketVaultAbi, functionName: "balanceOf", args: [w, token] }).catch(() => 0n) : 0n,
      ]);
      return Number(formatUnits(a + b, t.decimals)) * (t.nav_price ?? 0);
    }),
  );
  return usdc + vals.reduce((s, v) => s + v, 0);
}

/** Counts one AI answer for this wallet today. False when the daily allowance is used up. */
export function takeAi(wallet: string, n = DAILY_AI): boolean {
  const use = (g.__spTermUse ??= new Map());
  const day = new Date().toISOString().slice(0, 10);
  const u = use.get(wallet);
  if (!u || u.day !== day) {
    use.set(wallet, { day, n: 1 });
    if (use.size > 50_000) use.clear();
    return true;
  }
  if (u.n >= n) return false;
  u.n++;
  return true;
}

/** Shared answers to general questions (not about anyone's wallet), 30 minutes. */
export function cached<T>(key: string): T | undefined {
  const c = (g.__spTermCache ??= new Map());
  const hit = c.get(key);
  return hit && Date.now() - hit.at < 30 * 60_000 ? (hit.v as T) : undefined;
}
export function remember(key: string, v: unknown) {
  const c = (g.__spTermCache ??= new Map());
  c.set(key, { at: Date.now(), v });
  if (c.size > 2000) c.clear();
}
export const questionKey = (q: string) => q.toLowerCase().replace(/[^a-z0-9$% ]+/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
