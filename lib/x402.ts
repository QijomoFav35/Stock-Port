/**
 * Standard x402 on Base for Stock Port's paid endpoints, self-settled (no outside facilitator).
 *
 * Any x402 client works unchanged:
 *  - 402 answer: JSON body (x402 v1 shape, for older clients) plus the base64 PAYMENT-REQUIRED header (v2).
 *  - The client signs an EIP-3009 TransferWithAuthorization for USDC ("exact" scheme) and retries with
 *    PAYMENT-SIGNATURE (v2) or X-PAYMENT (v1), base64 JSON.
 *  - We check the signature, amount, payee, time window, nonce and balance, then submit
 *    USDC.transferWithAuthorization ourselves (gas from X402_SETTLER_KEY, else KEEPER_PRIVATE_KEY), wait for it, and
 *    answer with the resource plus PAYMENT-RESPONSE / X-PAYMENT-RESPONSE (base64 settlement).
 *
 * The SpendAgent route (X-PAYMENT: <tx hash>, lib/paywall.ts) stays for agents that pay by borrowing against stocks.
 * Server env: PAYWALL_PAYEE (receives payments), PAYWALL_PRICE_USDC (default 0.05), X402_SETTLER_KEY (optional).
 */
import {
  createWalletClient,
  encodeFunctionData,
  fallback,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  parseSignature,
  verifyTypedData,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { withBuilderCode } from "@/lib/attribution";
import { PAYWALL_PAYEE, PAYWALL_PRICE } from "@/lib/paywall";

const NETWORK_V2 = "eip155:8453";
const NETWORK_V1 = "base";
const TIMEOUT_S = 300;
const USDC_DOMAIN = { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: USDC_BASE } as const;

const settlerKey = (process.env.X402_SETTLER_KEY || process.env.KEEPER_PRIVATE_KEY || "") as Hex;
export const X402_ON = !!PAYWALL_PAYEE && /^0x[0-9a-fA-F]{64}$/.test(settlerKey);

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");

export type Listing = { schema: object; example: object; params?: Record<string, object>; input?: Record<string, string> };
/** Directory listing data for a GET: how to call it and what comes back. Changes no price or check. */
function bazaarInfo(output: Listing) {
  return {
    info: { input: { type: "http", method: "GET", queryParams: output.input ?? {} }, output: { type: "json", example: output.example } },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        input: {
          type: "object",
          properties: { type: { type: "string", const: "http" }, method: { type: "string", enum: ["GET"] }, queryParams: { type: "object", properties: output.params ?? {} } },
          required: ["type", "method"],
          additionalProperties: false,
        },
        output: { type: "object", properties: { type: { type: "string" }, example: output.schema }, required: ["type"] },
      },
      required: ["input"],
    },
  };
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
    ...(output ? { extensions: { bazaar: bazaarInfo(output) } } : {}),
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
  return { v1, header: b64(v2) };
}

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

/** Verify an x402 "exact" USDC payment and settle it onchain. */
export async function settleX402(header: string, price = PAYWALL_PRICE): Promise<Settled> {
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
  if (after > now || before < now + 6n) return { ok: false, why: "authorization outside its time window", version };

  const msg = { from: getAddress(a.from), to: getAddress(a.to), value, validAfter: after, validBefore: before, nonce: a.nonce };
  const good = await verifyTypedData({ address: msg.from, domain: USDC_DOMAIN, types: TYPES, primaryType: "TransferWithAuthorization", message: msg, signature: sig }).catch(() => false);
  if (!good) return { ok: false, why: "bad signature", version };
  const [usedNonce, bal] = await Promise.all([
    publicClient.readContract({ address: USDC_BASE, abi: authAbi, functionName: "authorizationState", args: [msg.from, msg.nonce] }),
    publicClient.readContract({ address: USDC_BASE, abi: authAbi, functionName: "balanceOf", args: [msg.from] }),
  ]);
  if (usedNonce) return { ok: false, why: "authorization already used", version };
  if (bal < value) return { ok: false, why: "insufficient USDC", version };

  const { v, r, s, yParity } = parseSignature(sig);
  const account = privateKeyToAccount(settlerKey);
  const wallet = createWalletClient({ account, chain: base, transport: fallback([http(process.env.BASE_RPC_URL || undefined), http("https://mainnet.base.org")]) });
  const data = encodeFunctionData({
    abi: authAbi,
    functionName: "transferWithAuthorization",
    args: [msg.from, msg.to, value, after, before, msg.nonce, Number(v ?? BigInt(yParity + 27)), r, s],
  });
  const tx = await wallet.sendTransaction({ to: USDC_BASE, data: withBuilderCode(data) });
  const rc = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 30_000 });
  if (rc.status !== "success") return { ok: false, why: "settlement reverted", version };
  return { ok: true, payer: msg.from, tx, version };
}

/** Headers for the paid answer: settlement receipt in both v2 and v1 header names. */
export function settlementHeaders(s: Extract<Settled, { ok: true }>, price = PAYWALL_PRICE) {
  const body = b64({ success: true, transaction: s.tx, network: NETWORK_V2, payer: s.payer, amount: price.toString() });
  return { "PAYMENT-RESPONSE": body, "X-PAYMENT-RESPONSE": body, "Access-Control-Expose-Headers": "PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, PAYMENT-REQUIRED" };
}
