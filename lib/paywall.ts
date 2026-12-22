/**
 * HTTP 402 paywall settled by the Spend Agent. An agent asks for a paid resource, gets 402 with the price, the payee
 * and a one-time memo; it pays with SpendAgent.spend(user, payTo, amount, memo), which borrows that USDC against the
 * user's stocks on Aave V4; then it asks again with the tx hash in X-PAYMENT. We check the Spent event onchain.
 *
 * Same request/402/retry shape as x402, but settled by an onchain SpendAgent payment instead of a signed USDC
 * authorization, because the payer is a contract borrowing on the user's behalf, not a wallet holding USDC.
 *
 * Server env: PAYWALL_PAYEE (address that receives payments), PAYWALL_SECRET (32+ chars; falls back to
 * KEEPER_CRON_SECRET), PAYWALL_PRICE_USDC (default 0.25).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { decodeEventLog, getAddress, isAddress, isAddressEqual, parseUnits, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { SPEND_AGENT, bytes32ToMemo, spendAgentAbi } from "@/lib/spendAgent";
import { USDC_BASE } from "@/lib/constants";

const rawPayee = process.env.PAYWALL_PAYEE ?? "";
export const PAYWALL_PAYEE: Address | undefined = isAddress(rawPayee) ? getAddress(rawPayee) : undefined;
const SECRET = process.env.PAYWALL_SECRET || process.env.KEEPER_CRON_SECRET || "";
export const PAYWALL_PRICE = parseUnits(process.env.PAYWALL_PRICE_USDC || "0.25", 6);
export const PAYWALL_ON = !!(PAYWALL_PAYEE && SPEND_AGENT && SECRET.length >= 32);
const MEMO_TTL_S = 3600;

const sign = (s: string) => createHmac("sha256", SECRET).update(s).digest("hex").slice(0, 16);

/** One-time memo, 31 bytes: "<tag>:<unix seconds>:<16 hex hmac>". Stateless, expires after an hour. */
export function newMemo(tag: string, now = Math.floor(Date.now() / 1000)): string {
  const body = `${tag.slice(0, 3)}:${now}`;
  return `${body}:${sign(body)}`;
}

function memoValid(memo: string, tag: string, now = Math.floor(Date.now() / 1000)): boolean {
  const parts = memo.split(":");
  if (parts.length !== 3 || parts[0] !== tag.slice(0, 3)) return false;
  const ts = Number(parts[1]);
  if (!Number.isFinite(ts) || now - ts > MEMO_TTL_S || ts - now > 60) return false;
  const want = Buffer.from(sign(`${parts[0]}:${parts[1]}`));
  const got = Buffer.from(parts[2]);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The 402 body: what to pay, to whom, and how. */
export function paymentRequired(tag: string, resource: string, description: string, price = PAYWALL_PRICE) {
  return {
    error: "payment_required",
    scheme: "spend-agent",
    network: "eip155:8453",
    asset: USDC_BASE,
    amount: price.toString(),
    amountUsd: Number(price) / 1e6,
    payTo: PAYWALL_PAYEE,
    spendAgent: SPEND_AGENT,
    memo: newMemo(tag),
    resource,
    description,
    how: "Call SpendAgent.spend(user, payTo, amount, memo as bytes32), then repeat this request with header X-PAYMENT: <tx hash>. The payee must be on the user's approved list.",
  };
}

const used = ((globalThis as unknown as { __paywallUsed?: Set<string> }).__paywallUsed ??= new Set<string>());
const pending = new Set<string>();

/** Checks the tx: a SpendAgent Spent event to our payee, at least the price, with a fresh memo for this tag. */
export async function verifyPayment(hash: string, tag: string, price = PAYWALL_PRICE): Promise<{ ok: true; user: Address } | { ok: false; why: string }> {
  if (!PAYWALL_ON || !SPEND_AGENT || !PAYWALL_PAYEE) return { ok: false, why: "paywall not configured" };
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return { ok: false, why: "X-PAYMENT must be a tx hash" };
  const key = hash.toLowerCase();
  if (used.has(key) || pending.has(key)) return { ok: false, why: "this payment was already used" };
  // Hold the hash while it's being checked, so two requests sent at the same moment can't both pass.
  pending.add(key);
  try {
    return await check(hash, key, tag, price);
  } finally {
    pending.delete(key);
  }
}

async function check(hash: string, key: string, tag: string, price: bigint): Promise<{ ok: true; user: Address } | { ok: false; why: string }> {
  if (!SPEND_AGENT || !PAYWALL_PAYEE) return { ok: false, why: "paywall not configured" };
  const rc = await publicClient.getTransactionReceipt({ hash: hash as Hex }).catch(() => null);
  if (!rc) return { ok: false, why: "tx not found yet, try again in a few seconds" };
  if (rc.status !== "success") return { ok: false, why: "tx reverted" };
  for (const l of rc.logs) {
    if (!isAddressEqual(l.address, SPEND_AGENT)) continue;
    try {
      const ev = decodeEventLog({ abi: spendAgentAbi, data: l.data, topics: l.topics });
      if (ev.eventName !== "Spent") continue;
      const a = ev.args as unknown as { user: Address; payee: Address; amount: bigint; memo: Hex };
      if (!isAddressEqual(a.payee, PAYWALL_PAYEE) || a.amount < price) continue;
      if (!memoValid(bytes32ToMemo(a.memo), tag)) continue;
      used.add(key);
      return { ok: true, user: a.user };
    } catch {}
  }
  return { ok: false, why: "no matching Spend Agent payment in that tx" };
}
