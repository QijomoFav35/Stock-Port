/**
 * Reads a Solana transaction and says whether it is the bridge that was asked for. No network and no package, so
 * scripts/check-solana.mjs can test it with real transactions.
 *
 * On the other networks checkBridgeTx (lib/bridge.ts) reads LI.FI's call. LI.FI sends Solana transactions as one block
 * of bytes, and most of its Solana routes only carry an order number: nobody could see who receives the money. So
 * Stock Port takes one route, Mayan Swift v2, whose order names the receiver, the network and the least that arrives.
 * Everything in the transaction must be on the list below. Anything else is refused.
 */
import { sha256, type Address } from "viem";

export const SOL_CHAIN_ID = 1151111081099710; // LI.FI's number for Solana
export const SOL_NATIVE = "11111111111111111111111111111111";
export const SOL_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Wrapped ETH on Solana, from Wormhole. */
const ETH_SOL = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WSOL = "So11111111111111111111111111111111111111112";

const SYSTEM = SOL_NATIVE;
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const BUDGET = "ComputeBudget111111111111111111111111111111";
const JUPITER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
/** Jupiter's two swap calls that say the exact amount in: where that number is, and which accounts pay, are paid and name the tokens. */
const SWAPS: Record<string, { amount: number; user: number; from: number; to: number; mintIn: number; mintOut: number }> = {
  bb64facc31c4af14: { amount: 8, user: 0, from: 1, to: 7, mintIn: 3, mintOut: 4 }, // route_v2
  d19853937cfed8e9: { amount: 9, user: 1, from: 2, to: 5, mintIn: 6, mintOut: 7 }, // shared_accounts_route_v2
};
/** LI.FI's marker with the order number. It gets no account of the payer. */
const LIFI_MARK = "3i5JeuZuUxeKtVysUnwQNGerJP2bSMX9fTFfS4Nxe3Br";
/** From docs.mayan.finance/architecture/swift and Mayan's own package (@mayanfinance/swap-sdk 16.2.0), Dec 30, 2026. */
const SWIFT = "mayan34VedncxdK2XobtvWFDXQASUTBXhUVzt2kKgny";
const PROXY = "D8C8iW6zmoKg5TRr8nQ7h14TMWqQX8FiBdj2ju5MF3wa";
const INIT_ORDER = "204c290c27a284db";
const ORDER_BYTES = 198;
/** Wormhole's number for Base. */
const TO_BASE = 30;
/** Network fee with tip, in lamports. 0.005 SOL. */
const MAX_FEE = 5_000_000n;
/** What the wallet may lose in SOL besides the amount: network fee and small deposits for new accounts. 0.01 SOL. */
export const SOL_COSTS = 10_000_000n;

export class SolanaCheckError extends Error {}
const stop = (why: string): never => {
  throw new SolanaCheckError(why);
};

// ------------------------------------------------------------------ bytes

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function toBase58(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = n * 256n + BigInt(x);
  let s = "";
  for (; n > 0n; n /= 58n) s = B58[Number(n % 58n)] + s;
  for (const x of b) {
    if (x) break;
    s = "1" + s;
  }
  return s;
}
export function fromBase58(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("not base58");
    n = n * 58n + BigInt(i);
  }
  const out: number[] = [];
  for (; n > 0n; n /= 256n) out.unshift(Number(n % 256n));
  for (const c of s) {
    if (c !== "1") break;
    out.unshift(0);
  }
  return Uint8Array.from(out);
}
/** A Solana address: 32 bytes. */
export function isSolAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  return fromBase58(s).length === 32;
}
export const isSolSignature = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s) && fromBase58(s).length === 64;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** Little-endian number. */
const le = (b: Uint8Array, at: number, size: number) => {
  if (at + size > b.length) stop("the transaction is cut off");
  let n = 0n;
  for (let i = size - 1; i >= 0; i--) n = n * 256n + BigInt(b[at + i]);
  return n;
};

// ------------------------------------------------------------------ token account of a wallet

const P = 2n ** 255n - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const pow = (b: bigint, e: bigint) => {
  let r = 1n;
  for (b %= P; e > 0n; e >>= 1n) {
    if (e & 1n) r = (r * b) % P;
    b = (b * b) % P;
  }
  return r;
};
/** True for a point on ed25519, so an address that could have a private key. */
function onCurve(b: Uint8Array): boolean {
  const y = le(b, 0, 32) & (2n ** 255n - 1n);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  const u = (y2 - 1n + P) % P;
  const v = (D * y2 + 1n) % P;
  const x2 = (u * pow(v, P - 2n)) % P;
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
/** Where a wallet keeps a token (its associated token account). Free nodes don't list accounts, so it is worked out. */
export function tokenAccount(owner: string, mint: string): string {
  const parts = [owner, TOKEN, mint].map(fromBase58);
  const tail = [...fromBase58(ATA), ...new TextEncoder().encode("ProgramDerivedAddress")];
  for (let bump = 255; bump >= 0; bump--) {
    const h = sha256(Uint8Array.from([...parts.flatMap((p) => [...p]), bump, ...tail]), "bytes");
    if (!onCurve(h)) return toBase58(h);
  }
  return stop("no token account for this wallet");
}

// ------------------------------------------------------------------ transaction

type Ix = { program: number; accounts: number[]; data: Uint8Array };
type Lookup = { table: string; writable: number[]; readonly: number[] };
export type SolTx = { signatures: number; signers: number; keys: string[]; instructions: Ix[]; lookups: Lookup[] };

/** A version 0 transaction. Older and newer kinds are refused. */
export function readTx(b: Uint8Array): SolTx {
  let at = 0;
  const byte = () => (at < b.length ? b[at++] : stop("the transaction is cut off"));
  const take = (n: number) => {
    if (at + n > b.length) stop("the transaction is cut off");
    return b.slice(at, (at += n));
  };
  const count = () => {
    let n = 0;
    for (let i = 0; i < 3; i++) {
      const x = byte();
      n |= (x & 127) << (7 * i);
      if (!(x & 128)) return n;
    }
    return stop("the transaction can't be read");
  };
  const list = <T,>(f: () => T) => Array.from({ length: count() }, f);
  const signatures = count();
  take(64 * signatures);
  if (byte() !== 0x80) stop("the transaction is of an unknown kind");
  const signers = byte();
  take(2);
  const keys = list(() => toBase58(take(32)));
  take(32);
  const instructions = list(() => ({ program: byte(), accounts: list(byte), data: take(count()) }));
  const lookups = list(() => ({ table: toBase58(take(32)), writable: list(byte), readonly: list(byte) }));
  if (at !== b.length) stop("the transaction has extra data");
  return { signatures, signers, keys, instructions, lookups };
}

/** Addresses in a lookup table account: 56 bytes of header, then 32 per address. */
export function readTable(b: Uint8Array): string[] {
  if (b.length < 56 || (b.length - 56) % 32 || le(b, 0, 4) !== 1n) stop("an address list can't be read");
  return Array.from({ length: (b.length - 56) / 32 }, (_, i) => toBase58(b.slice(56 + i * 32, 88 + i * 32)));
}

export type SolAsk = {
  /** Solana wallet that pays, and gets the money back if the bridge can't finish. */ payer: string;
  /** SOL_NATIVE or SOL_USDC. */ token: string;
  amount: bigint;
  /** Wallet on Base that receives. */ account: Address;
  /** Token on Base, the zero address for ETH, with its decimals. */ toToken: Address;
  toDecimals: number;
  /** The least that arrives, as shown on screen. */ minimum: bigint;
};

const evm = (a: Address) => "0".repeat(24) + a.slice(2).toLowerCase();

/** Throws unless every part of `tx` is part of exactly this bridge. `tables`: the addresses of each lookup table. */
export function checkSolanaTx(tx: SolTx, tables: Map<string, string[]>, want: SolAsk, nowS = Math.floor(Date.now() / 1000)) {
  if (tx.signatures !== 1 || tx.signers !== 1 || tx.keys[0] !== want.payer) stop("someone else would have to sign too");
  const looked = (pick: "writable" | "readonly") => tx.lookups.flatMap((l) => l[pick].map((i) => tables.get(l.table)?.[i] ?? stop("an address is unknown")));
  const keys = [...tx.keys, ...looked("writable"), ...looked("readonly")];
  const key = (i: number) => keys[i] ?? stop("an address is unknown");
  const native = want.token === SOL_NATIVE;
  if (!native && want.token !== SOL_USDC) stop("this token isn't supported");

  let units = 200_000n * BigInt(tx.instructions.length);
  let tip = 0n;
  /** Leaves the wallet as LI.FI's fee, and as the amount that is bridged. */
  let fee = 0n;
  let moved = 0n;
  let movedTo = "";
  let swap: { amount: bigint; to: string; mintOut: string } | undefined;
  let order: { accounts: string[]; data: Uint8Array } | undefined;

  for (const ix of tx.instructions) {
    if (order) stop("something runs after the bridge");
    const program = key(ix.program);
    const a = ix.accounts.map(key);
    const d = ix.data;
    if (program === BUDGET) {
      if (d[0] === 2 && d.length === 5) units = le(d, 1, 4);
      else if (d[0] === 3 && d.length === 9) tip = le(d, 1, 8);
      else stop("the network fee can't be read");
    } else if (program === LIFI_MARK) {
      if (a.includes(want.payer)) stop("an unknown step uses your wallet");
    } else if (program === SYSTEM) {
      if (!native || d.length !== 12 || le(d, 0, 4) !== 2n || a[0] !== want.payer) stop("SOL would leave your wallet in an unknown way");
      fee += le(d, 4, 8);
    } else if (program === TOKEN) {
      // TransferChecked: from, token, to, owner.
      if (native || d.length !== 10 || d[0] !== 12 || a[1] !== want.token || a[3] !== want.payer) stop("a token would leave your wallet in an unknown way");
      fee += le(d, 1, 8);
    } else if (program === JUPITER) {
      const w = SWAPS[hex(d.slice(0, 8))];
      if (!w || swap) return stop("a swap can't be read");
      const mint = native ? WSOL : want.token;
      if (a[w.user] !== want.payer || a[w.mintIn] !== mint || a[w.from] !== tokenAccount(want.payer, mint)) stop("a swap would use another token");
      swap = { amount: le(d, w.amount, 8), to: a[w.to], mintOut: a[w.mintOut] };
    } else if (program === PROXY) {
      const [target, ...rest] = a;
      if (target === ATA) {
        if (d.length > 1 || (d.length === 1 && d[0] !== 1)) stop("an account step can't be read");
      } else if (target === SYSTEM) {
        if (!native || d.length !== 12 || le(d, 0, 4) !== 2n || rest[0] !== want.payer) stop("SOL would leave your wallet in an unknown way");
        moved += le(d, 4, 8);
      } else if (target === TOKEN) {
        if (d.length === 9 && d[0] === 3) {
          // Transfer: from, to, owner.
          if (native || rest[0] !== tokenAccount(want.payer, want.token) || rest[2] !== want.payer || movedTo) stop("a token would leave your wallet in an unknown way");
          moved += le(d, 1, 8);
          movedTo = rest[1];
        } else if (d.length === 1 && d[0] === 9) {
          // CloseAccount, for wrapped SOL that is left over: account, where its SOL goes, owner.
          if (!native || rest[0] !== tokenAccount(want.payer, WSOL) || rest[1] !== want.payer) stop("an account would be closed");
        } else if (!(d.length === 1 && d[0] === 17)) stop("a token step can't be read");
      } else if (target === SWIFT) {
        order = { accounts: rest, data: d };
      } else stop("an unknown program would run");
    } else stop("an unknown program would run");
  }

  if ((units * tip) / 1_000_000n > MAX_FEE) stop("the network fee is too high");
  // SOL is wrapped first and then swapped, so it is the same money. A token goes either into the swap or into the order.
  if (swap && (native ? swap.amount !== moved : moved > 0n)) stop("the swap asked for a different amount");
  const total = fee + (swap && !native ? swap.amount : moved);
  // LI.FI rounds both parts down, so a unit or two may stay in the wallet.
  if (total > want.amount || total + 2n < want.amount) stop("the bridge asked for a different amount");
  if (fee * 200n > want.amount) stop("the bridge fee is too high");
  if (!order) return stop("there is no bridge in it");

  const { accounts: o, data: d } = order;
  if (d.length !== ORDER_BYTES || hex(d.slice(0, 8)) !== INIT_ORDER || o.length !== 10) stop("the bridge order can't be read");
  // Refund to, sender, state, its token account, sender's token account, extra call (the program itself = none).
  if (o[0] !== want.payer || o[1] !== want.payer) stop("a refund would go to another address");
  if (o[5] !== SWIFT) stop("the bridge runs extra steps on the way");
  const input = le(d, 8, 8);
  if (swap ? o[3] !== swap.to || o[6] !== swap.mintOut : native || o[3] !== movedTo || input !== moved || o[6] !== want.token) stop("the money doesn't match the bridge order");
  if (hex(d.slice(25, 57)) !== evm(want.account)) stop("the money would go to another address");
  if (le(d, 57, 2) !== BigInt(TO_BASE)) stop("the bridge ends on another network");
  if (hex(d.slice(59, 91)) !== evm(want.toToken)) stop("the bridge ends in another token");
  // Mayan counts with 8 decimals at most.
  const cut = 10n ** BigInt(Math.max(0, want.toDecimals - 8));
  if (want.minimum <= 0n || le(d, 91, 8) < want.minimum / cut) stop("less would arrive than shown");
  if (input <= 0n) stop("the bridge order has no amount");
  // What is locked for the solver: only these two, and at least as much of it as must arrive when both ends are the same.
  if (o[6] !== SOL_USDC && o[6] !== ETH_SOL) stop("a swap would end in another token");
  const alike = o[6] === SOL_USDC ? want.toToken.toLowerCase() === USDC_BASE.toLowerCase() : /^0x0{40}$/.test(want.toToken);
  if (alike && input < le(d, 91, 8)) stop("the bridge order has too little in it");
  const costs = le(d, 17, 8) + le(d, 107, 8) + le(d, 115, 8);
  if (costs * 50n > input) stop("a refund would cost too much");
  const until = Number(le(d, 123, 8));
  if (until < nowS + 30 || until > nowS + 86_400) stop("the bridge order has no sensible end time");
  if (d[163] + d[164] > 50) stop("the bridge fee is too high");
}

// ------------------------------------------------------------------ dry run

type Bal = { owner?: string; mint: string; uiTokenAmount: { amount: string } };
export type DryRun = { err: unknown; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: Bal[]; postTokenBalances?: Bal[] };

/** What the wallet has before and after, from a node that ran the transaction without sending it. */
export function checkDryRun(r: DryRun, want: Pick<SolAsk, "payer" | "token" | "amount">) {
  const [before, after] = [r.preBalances?.[0], r.postBalances?.[0]];
  if (before === undefined || after === undefined || !r.preTokenBalances || !r.postTokenBalances) return stop("the test run gave no balances");
  if (BigInt(before) - BigInt(after) > (want.token === SOL_NATIVE ? want.amount : 0n) + SOL_COSTS) stop("too much SOL would leave your wallet");
  const sum = (l: Bal[]) => {
    const m = new Map<string, bigint>();
    for (const t of l) if (t.owner === want.payer) m.set(t.mint, (m.get(t.mint) ?? 0n) + BigInt(t.uiTokenAmount.amount));
    return m;
  };
  const now = sum(r.postTokenBalances);
  for (const [mint, had] of sum(r.preTokenBalances)) if (had - (now.get(mint) ?? 0n) > (mint === want.token ? want.amount : 0n)) stop("a token would leave your wallet");
}
