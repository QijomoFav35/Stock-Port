/**
 * Who may use the Stock Port Terminal, and how much.
 *
 * The terminal calls paid AI APIs, so it is for Stock Port users, not anonymous visitors:
 *  1. Connect a wallet (or create one with Privy email sign-in).
 *  2. Sign a free message once (no gas) that proves the wallet is yours. Without this anyone could send someone
 *     else's address.
 * No balance is needed: people can ask before they have any money here.
 * The server then sets an HttpOnly cookie for 24 hours. Each wallet gets a daily number of AI answers; quick requests
 * (the fast path) don't count. General questions are answered once and shared from a cache for 30 minutes.
 *
 * Env: TERMINAL_SECRET (any long random string) signs the cookie. Without it a random secret is made at boot, so
 * everyone simply signs in again after a deploy. TERMINAL_DAILY_AI (default 40) is per wallet. Wallets are free to make, so
 * TERMINAL_TOTAL_AI (default 500) caps everyone together and IP_AI caps each connection: the market insights use the same AI keys.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { signInMessage } from "@/lib/terminalBus";

export const SESSION_COOKIE = "sp_term";
const SESSION_MS = 24 * 3600 * 1000;
export const DAILY_AI = Number(process.env.TERMINAL_DAILY_AI || 40);
export const TOTAL_AI = Number(process.env.TERMINAL_TOTAL_AI || 500);
/** Per connection a day. High, because phone networks put many people behind one address. */
export const IP_AI = 150;
/** Typing suggestions a day: per wallet, per connection, and everyone together. After that the built-in list answers. */
export const SUGGEST_AI = { wallet: 300, ip: 600, total: 3000 };

const g = globalThis as unknown as { __spTermSecret?: string; __spTermUse?: Map<string, { day: string; n: number }>; __spTermCache?: Map<string, { at: number; v: unknown }> };
const secret = () => process.env.TERMINAL_SECRET || (g.__spTermSecret ??= randomBytes(32).toString("hex"));
const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");

/** Checks the signature and its age. Returns the cookie value, or a reason it was refused. */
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
/** The whole question, so nobody can hide extra text in one and have its answer shown to people who ask the plain one. */
export const questionKey = (q: string) => createHash("sha256").update(q.toLowerCase().replace(/\s+/g, " ").trim()).digest("base64url");
