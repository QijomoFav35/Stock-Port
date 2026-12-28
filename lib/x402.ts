/**
 * Standard x402 on Base for Stock Port's paid endpoints. Coinbase's facilitator settles when its key is set
 * (lib/cdpFacilitator.ts); without the key, or when it gives no verdict, we settle ourselves.
 *
 * Any x402 client works unchanged:
 *  - 402 answer: JSON body (x402 v1 shape, for older clients) plus the base64 PAYMENT-REQUIRED header (v2).
 *  - The client signs an EIP-3009 TransferWithAuthorization for USDC ("exact" scheme) and retries with
 *    PAYMENT-SIGNATURE (v2) or X-PAYMENT (v1), base64 JSON.
 *  - We check the signature, amount, payee, time window, nonce and balance, then Coinbase submits it, or we send
 *    USDC.transferWithAuthorization ourselves (gas from X402_SETTLER_KEY, else KEEPER_PRIVATE_KEY). We wait for it and
 *    answer with the resource plus PAYMENT-RESPONSE / X-PAYMENT-RESPONSE (base64 settlement).
 *  - USDC takes each authorization once, so trying both ways can never charge twice.
 *
 * The SpendAgent route (X-PAYMENT: <tx hash>, lib/paywall.ts) stays for agents that pay by borrowing against stocks.
 * Server env: PAYWALL_PAYEE (receives payments), PAYWALL_PRICE_USDC (default 0.05), X402_SETTLER_KEY (optional),
 * CDP_API_KEY_ID and CDP_API_KEY_SECRET (optional, Coinbase settles).
 */
import {
  createWalletClient,
  encodeFunctionData,
  fallback,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  parseAbiItem,
  parseEventLogs,
  parseSignature,
  verifyTypedData,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { oneAtATime } from "@/lib/oneAtATime";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { BUILDER_CODE, withBuilderCode } from "@/lib/attribution";
import { CDP_ON, cdpSettle } from "@/lib/cdpFacilitator";
import { PAYWALL_PAYEE, PAYWALL_PRICE } from "@/lib/paywall";

const NETWORK_V2 = "eip155:8453";
const NETWORK_V1 = "base";
const TIMEOUT_S = 300;
const USDC_DOMAIN = { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: USDC_BASE } as const;

const settlerKey = (process.env.X402_SETTLER_KEY || process.env.KEEPER_PRIVATE_KEY || "") as Hex;
const SELF_ON = /^0x[0-9a-fA-F]{64}$/.test(settlerKey);
export const X402_ON = !!PAYWALL_PAYEE && (SELF_ON || CDP_ON);

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");

export type Listing = { schema: object; example: object; params?: Record<string, { type: string; description: string; required?: boolean }>; input?: Record<string, string> };
/** Directory listing data for a GET: how to call it and what comes back. Changes no price or check. */
function bazaarInfo(output: Listing) {
  const params = Object.entries(output.params ?? {});
  // Directories check the example against the schema: numbers as numbers, and required as a list beside the parameters.
  const example = Object.fromEntries(Object.entries(output.input ?? {}).map(([k, v]) => [k, output.params?.[k]?.type === "number" ? Number(v) : v]));
  const properties = Object.fromEntries(params.map(([k, p]) => [k, { type: p.type, description: p.description }]));
  const required = params.filter(([, p]) => p.required).map(([k]) => k);
  return {
    info: { input: { type: "http", method: "GET", queryParams: example }, output: { type: "json", example: output.example } },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        input: {
          type: "object",
          properties: { type: { type: "string", const: "http" }, method: { type: "string", enum: ["GET"] }, queryParams: { type: "object", properties, ...(required.length ? { required } : {}) } },
          required: ["type", "method", ...(required.length ? ["queryParams"] : [])],
          additionalProperties: false,
        },
        output: { type: "object", properties: { type: { type: "string" }, example: output.schema }, required: ["type"] },
      },
      required: ["input"],
    },
  };
}

/** Keeps our Builder Code on payments that Coinbase submits (x402 builder-code extension, ERC-8021 schema 2). */
function builderCode() {
  if (!CDP_ON || !/^[a-z0-9_]{1,32}$/.test(BUILDER_CODE)) return {};
  const code = { type: "string", pattern: "^[a-z0-9_]{1,32}$" };
  const schema = { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", properties: { a: code, w: code, s: { type: "array", items: code } } };
  return { "builder-code": { info: { a: BUILDER_CODE }, schema } };
}

/** What a client must pay for `url`, in x402 v2 and v1 shapes. */
export function x402Required(url: string, description: string, output?: Listing, price = PAYWALL_PRICE) {
  const amount = price.toString();
  const extra = { name: USDC_DOMAIN.name, version: USDC_DOMAIN.version };
  const v2 = {
    x402Version: 2,
    error: "payment_required",
    resource: { url, description, mimeType: "application/json", serviceName: "Stock Port" },
    accepts: [{ scheme: "exact", network: NETWORK_V2, amount, asset: USDC_BASE, payTo: PAYWALL_PAYEE, maxTimeoutSeconds: TIMEOUT_S, extra }],
    ...(output ? { extensions: { bazaar: bazaarInfo(output), ...builderCode() } } : {}),
  };
  const v1 = {
    x402Version: 1,
    error: "payment_required",
    accepts: [
      {
        scheme: "exact",
        network: NETWORK_V1,
        maxAmountRequired: amount,
        resource: url,
        description,
        mimeType: "application/json",
        payTo: PAYWALL_PAYEE,
        maxTimeoutSeconds: TIMEOUT_S,
        asset: USDC_BASE,
        extra,
      },
    ],
  };
  return { v1, v2, header: b64(v2) };
}
export type Offer = ReturnType<typeof x402Required>["v2"];

type Authorization = { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex };
type Payload = { x402Version?: number; scheme?: string; network?: string; accepted?: { scheme?: string; network?: string }; payload?: { signature?: Hex; authorization?: Authorization } };

/** True when the header looks like an x402 payload (base64 JSON), not a SpendAgent tx hash. */
export const isX402Header = (h: string) => !/^0x[0-9a-fA-F]{64}$/.test(h.trim());

const authAbi = [
  {
    type: "function",
    name: "transferWithAuthorization",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "from" },
      { type: "address", name: "to" },
      { type: "uint256", name: "value" },
      { type: "uint256", name: "validAfter" },
      { type: "uint256", name: "validBefore" },
      { type: "bytes32", name: "nonce" },
      { type: "uint8", name: "v" },
      { type: "bytes32", name: "r" },
      { type: "bytes32", name: "s" },
    ],
    outputs: [],
  },
  { type: "function", name: "authorizationState", stateMutability: "view", inputs: [{ type: "address" }, { type: "bytes32" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const usedEvent = parseAbiItem("event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)");
const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

type Signed = { from: Address; to: Address; value: bigint; validAfter: bigint; validBefore: bigint; nonce: Hex };

/** The tx that already carried this authorization, if it paid us in full. Looks for up to `waitMs`. */
async function findPaid(m: Signed, waitMs: number): Promise<Hash | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const tx = await lookUpPaid(m).catch(() => null);
    if (tx || Date.now() >= until) return tx;
    await new Promise((r) => setTimeout(r, 2_000));
  }
}
async function lookUpPaid(m: Signed): Promise<Hash | null> {
  const used = await publicClient.readContract({ address: USDC_BASE, abi: authAbi, functionName: "authorizationState", args: [m.from, m.nonce] });
  if (!used) return null;
  const head = await publicClient.getBlockNumber();
  const logs = await publicClient.getLogs({ address: USDC_BASE, event: usedEvent, args: { authorizer: m.from, nonce: m.nonce }, fromBlock: head - 1_500n, toBlock: head });
  const tx = logs[0]?.transactionHash;
  if (!tx) return null;
  // The same nonce could have been signed twice, once to another address: only money that reached us counts.
  const rc = await publicClient.getTransactionReceipt({ hash: tx });
  const paid = parseEventLogs({ abi: [transferEvent], logs: rc.logs }).some(
    (l) => isAddressEqual(l.address, USDC_BASE) && isAddressEqual(l.args.from, m.from) && isAddressEqual(l.args.to, m.to) && l.args.value === m.value,
  );
  return rc.status === "success" && paid ? tx : null;
}

/** Payments that were sent but not confirmed in time, with our transaction if we sent one. Repeating the request picks them up. */
const owed = new Map<string, Hash | null>();
const LATE = "payment is still confirming, repeat the same request in a few seconds, you won't be charged twice";

/** What became of a payment that was slow the first time. */
async function collect(id: string, m: Signed): Promise<{ tx: Hash } | "waiting" | "failed"> {
  const ours = owed.get(id);
  const rc = ours ? await publicClient.getTransactionReceipt({ hash: ours }).catch(() => null) : null;
  const tx = rc?.status === "success" ? ours! : await findPaid(m, 4_000);
  if (tx) {
    owed.delete(id);
    return { tx };
  }
  // Failed for good, or its time ran out unused: nothing was taken.
  if (rc || Number(m.validBefore) * 1000 + 60_000 < Date.now()) {
    owed.delete(id);
    return "failed";
  }
  return "waiting";
}

/** Authorizations being settled now, so one payment sent twice at once can't buy two answers. */
const busy = new Set<string>();

const TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export type Settled = { ok: true; payer: Address; tx: Hash; version: number } | { ok: false; why: string; version: number };

/** Verify an x402 "exact" USDC payment and settle it onchain. `offer` is the 402 it answers. */
export async function settleX402(header: string, price: bigint, offer: Offer): Promise<Settled> {
  let p: Payload;
  try {
    p = JSON.parse(Buffer.from(header.trim(), "base64").toString("utf8")) as Payload;
  } catch {
    return { ok: false, why: "payment header is not base64 JSON", version: 2 };
  }
  const version = p.x402Version === 1 ? 1 : 2;
  if (!X402_ON || !PAYWALL_PAYEE) return { ok: false, why: "x402 not configured", version };
  const scheme = p.accepted?.scheme ?? p.scheme;
  const network = p.accepted?.network ?? p.network;
  if (scheme !== "exact") return { ok: false, why: "only the exact scheme is accepted", version };
  if (network !== NETWORK_V2 && network !== NETWORK_V1) return { ok: false, why: "pay on Base (eip155:8453)", version };
  const a = p.payload?.authorization;
  const sig = p.payload?.signature;
  if (!a || !sig || !isAddress(a.from) || !isAddress(a.to) || !/^0x[0-9a-fA-F]{64}$/.test(a.nonce)) return { ok: false, why: "missing authorization", version };
  if (!isAddressEqual(a.to, PAYWALL_PAYEE)) return { ok: false, why: "wrong payee", version };
  const value = BigInt(a.value);
  const after = BigInt(a.validAfter);
  const before = BigInt(a.validBefore);
  const now = BigInt(Math.floor(Date.now() / 1000));
  if (value < price) return { ok: false, why: "amount below price", version };
  const msg = { from: getAddress(a.from), to: getAddress(a.to), value, validAfter: after, validBefore: before, nonce: a.nonce };
  const id = `${msg.from}:${msg.nonce}`.toLowerCase();
  if (!owed.has(id) && (after > now || before < now + 6n)) return { ok: false, why: "authorization outside its time window", version };
  const good = await verifyTypedData({ address: msg.from, domain: USDC_DOMAIN, types: TYPES, primaryType: "TransferWithAuthorization", message: msg, signature: sig }).catch(() => false);
  if (!good) return { ok: false, why: "bad signature", version };
  if (busy.has(id)) return { ok: false, why: "authorization already being settled", version };
  busy.add(id);
  try {
    if (owed.has(id)) {
      const late = await collect(id, msg);
      if (late === "waiting") return { ok: false, why: LATE, version };
      if (late === "failed") return { ok: false, why: "that payment didn't go through, nothing was taken, sign a new one", version };
      return { ok: true, payer: msg.from, tx: late.tx, version };
    }
    const [usedNonce, bal] = await Promise.all([
      publicClient.readContract({ address: USDC_BASE, abi: authAbi, functionName: "authorizationState", args: [msg.from, msg.nonce] }),
      publicClient.readContract({ address: USDC_BASE, abi: authAbi, functionName: "balanceOf", args: [msg.from] }),
    ]);
    if (usedNonce) return { ok: false, why: "authorization already used", version };
    if (bal < value) return { ok: false, why: "insufficient USDC", version };

    // Coinbase settles exact amounts only. An overpayment is still good, we take it ourselves.
    if (CDP_ON && (value === price || !SELF_ON)) {
      const done = await cdpSettle(
        // Our own offer, not the caller's copy: what gets listed is what we wrote.
        { x402Version: 2, resource: offer.resource, accepted: offer.accepts[0], payload: { signature: sig, authorization: { from: msg.from, to: msg.to, value: String(value), validAfter: String(after), validBefore: String(before), nonce: msg.nonce } }, extensions: offer.extensions },
        offer.accepts[0],
      );
      if (done.kind === "paid") return { ok: true, payer: msg.from, tx: done.tx, version };
      console.warn(`[x402] coinbase ${done.kind}: ${done.why}`);
      // It may have gone out all the same, e.g. when the answer timed out.
      const sent = await findPaid(msg, done.kind === "unknown" ? 6_000 : 0);
      if (sent) return { ok: true, payer: msg.from, tx: sent, version };
      if (done.kind === "refused") return { ok: false, why: "payment refused by the facilitator", version };
      if (!SELF_ON) {
        owed.set(id, null);
        return { ok: false, why: LATE, version };
      }
    }
    return await settleSelf(id, msg, sig, version);
  } finally {
    busy.delete(id);
  }
}

/** Submit the authorization from our own wallet. */
async function settleSelf(id: string, msg: Signed, sig: Hex, version: number): Promise<Settled> {
  const { v, r, s, yParity } = parseSignature(sig);
  const account = privateKeyToAccount(settlerKey);
  const wallet = createWalletClient({ account, chain: base, transport: fallback([http(process.env.BASE_RPC_URL || undefined), http("https://mainnet.base.org")]) });
  const data = encodeFunctionData({
    abi: authAbi,
    functionName: "transferWithAuthorization",
    args: [msg.from, msg.to, msg.value, msg.validAfter, msg.validBefore, msg.nonce, Number(v ?? BigInt(yParity + 27)), r, s],
  });
  let tx: Hash;
  try {
    tx = await oneAtATime(account.address, () => wallet.sendTransaction({ to: USDC_BASE, data: withBuilderCode(data) }));
  } catch (e) {
    const sent = CDP_ON ? await findPaid(msg, 4_000) : null;
    if (sent) return { ok: true, payer: msg.from, tx: sent, version };
    throw e;
  }
  const rc = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 30_000 }).catch(() => null);
  if (!rc) {
    owed.set(id, tx);
    return { ok: false, why: LATE, version };
  }
  if (rc.status !== "success") {
    // Coinbase's copy got in first.
    const sent = CDP_ON ? await findPaid(msg, 4_000) : null;
    return sent ? { ok: true, payer: msg.from, tx: sent, version } : { ok: false, why: "settlement reverted", version };
  }
  return { ok: true, payer: msg.from, tx, version };
}

/** Headers for the paid answer: settlement receipt in both v2 and v1 header names. */
export function settlementHeaders(s: Extract<Settled, { ok: true }>, price = PAYWALL_PRICE) {
  const body = b64({ success: true, transaction: s.tx, network: NETWORK_V2, payer: s.payer, amount: price.toString() });
  return { "PAYMENT-RESPONSE": body, "X-PAYMENT-RESPONSE": body, "Access-Control-Expose-Headers": "PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, PAYMENT-REQUIRED" };
}
