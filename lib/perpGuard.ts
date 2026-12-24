/**
 * Veranta's servers write the messages and orders that get signed. These checks read them first, so a hacked or faulty
 * server can't have a wallet sign something else than what the person pressed. Layouts checked on 2026-12-24.
 */
import { getAddress, isAddressEqual, type Address } from "viem";
import { base } from "viem/chains";
import { PERPS, PERPS_CODE, PERPS_FEE_PCT, SLIPPAGE_PCT, type PerpSide } from "@/lib/perps";

export class GuardError extends Error {
  name = "GuardError";
}
const stop = (): never => {
  throw new GuardError("Stopped for your safety: Veranta sent back something you didn't ask for. Nothing was signed.");
};
const same = (a: unknown, b: Address) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) && isAddressEqual(getAddress(a.toLowerCase()), b);

type TypedData = { domain?: { chainId?: unknown; verifyingContract?: unknown }; primaryType?: string; types?: Record<string, unknown>; message?: Record<string, unknown> };

/** Enable Trading: only this wallet, only this browser's key, only until the date we chose, only on Veranta's router. */
export function assertDelegateMessage(td: TypedData, trader: Address, session: { address: Address; expiry: number }) {
  const m = td.message ?? {};
  const names = Object.keys(td.types ?? {}).filter((n) => n !== "EIP712Domain");
  if (
    td.primaryType !== "DelegateReq" ||
    names.join() !== "DelegateReq" ||
    Number(td.domain?.chainId) !== base.id ||
    !same(td.domain?.verifyingContract, PERPS.router) ||
    !same(m.trader, trader) ||
    !same(m.delegate, session.address) ||
    String(m.expiry) !== String(session.expiry) ||
    Object.keys(m).some((k) => !["trader", "delegate", "expiry", "deadline", "tnc", "nonce"].includes(k))
  )
    stop();
}

export type Wanted =
  | { kind: "open"; pair: number; side: PerpSide; margin: bigint; lev: number; limit?: number; tp?: number; sl?: number }
  | { kind: "close"; pair: number; index: number; margin: bigint }
  | { kind: "cancel"; pair: number; index: number };

const DELEGATED = "9a10cc32"; // delegatedAction(trader, call)
const CALL = { open: "19cde9a1", close: "e5a97c92", cancel: "b9b6573a" } as const;
const TAG = "9481c2bc";
const e10 = (n: number) => BigInt(Math.round(n * 1e10));
const near = (a: bigint, b: bigint) => (a > b ? a - b : b - a) <= 10n ** 6n; // a hundredth of a cent, for rounding

/** An order the trading key is about to send. */
export function assertOrderCall(call: { to?: string; data?: string; value?: unknown }, trader: Address, w: Wanted) {
  const data = (call.data ?? "").toLowerCase().replace(/^0x/, "");
  const at = (from: number) => BigInt(`0x${data.slice(from, from + 64) || "0"}`);
  if (!same(call.to, PERPS.router) || BigInt((call.value as string) ?? 0) !== 0n || !/^[0-9a-f]+$/.test(data)) stop();
  if (data.slice(0, 8) !== DELEGATED || !same(`0x${data.slice(32, 72)}`, trader) || at(72) !== 64n) stop();
  const size = Number(at(8 + 128)) * 2;
  const inner = data.slice(8 + 192, 8 + 192 + size);
  // Nothing may follow the call except the zeros that fill its last word.
  if (data.length !== 200 + Math.ceil(size / 64) * 64 || !/^0*$/.test(data.slice(200 + size))) stop();
  const word = (i: number) => BigInt(`0x${inner.slice(8 + i * 64, 8 + (i + 1) * 64) || "0"}`);
  if (inner.slice(0, 8) !== CALL[w.kind]) stop();
  const pair = BigInt(w.pair);
  let used: number;
  if (w.kind === "open") {
    used = 13;
    const limit = w.limit !== undefined;
    if (
      word(0) !== BigInt(trader) ||
      word(1) !== pair ||
      word(4) !== w.margin ||
      (limit && !near(word(5), e10(w.limit!))) ||
      word(6) !== (w.side === "long" ? 1n : 0n) ||
      word(7) !== e10(w.lev) ||
      !near(word(8), e10(w.tp ?? 0)) ||
      !near(word(9), e10(w.sl ?? 0)) ||
      word(11) !== (limit ? 2n : 0n) ||
      word(12) > e10(SLIPPAGE_PCT)
    )
      stop();
  } else if (w.kind === "close") {
    used = 4;
    if (word(0) !== pair || word(1) !== BigInt(w.index) || word(2) !== w.margin) stop();
  } else {
    used = 2;
    if (word(0) !== pair || word(1) !== BigInt(w.index)) stop();
  }
  // What follows the call is the app fee: our code and at most our rate, or nothing.
  const tail = inner.slice(8 + used * 64);
  if (/^0*$/.test(tail)) return;
  const code = PERPS_CODE ? Array.from(PERPS_CODE, (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").padEnd(64, "0") : "";
  if (!code || tail.length !== 136 || tail.slice(0, 64) !== code || tail.slice(128) !== TAG || BigInt(`0x${tail.slice(64, 128)}`) > e10(PERPS_FEE_PCT)) stop();
}
