/**
 * Coinbase's x402 facilitator: it submits the payment and pays the gas. A service is listed in Coinbase's Bazaar
 * (agentic.market) only after a payment settles here. Used when CDP_API_KEY_ID and CDP_API_KEY_SECRET are set;
 * lib/x402.ts settles payments itself otherwise, and when this service can't be reached. Server only.
 */
import { createPrivateKey, randomBytes, sign } from "node:crypto";

const HOST = "api.cdp.coinbase.com";
const PATH = "/platform/v2/x402/settle";
const TIMEOUT_MS = 30_000;

const keyId = (process.env.CDP_API_KEY_ID ?? "").trim();
// Dashboards often store a PEM key with "\n" written out.
const keySecret = (process.env.CDP_API_KEY_SECRET ?? "").trim().replace(/\\n/g, "\n");
export const CDP_ON = !!keyId && !!keySecret;

const b64url = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");

/** The two-minute token Coinbase asks for: Ed25519 keys (base64, 64 bytes) or EC keys (PEM). */
export function cdpToken(id: string, secret: string, method: string, host: string, path: string, now = Math.floor(Date.now() / 1000)): string {
  const pem = secret.includes("-----BEGIN");
  const raw = pem ? null : Buffer.from(secret, "base64");
  if (raw && raw.length !== 64) throw new Error("CDP_API_KEY_SECRET is not a valid key");
  const key = raw
    ? createPrivateKey({ format: "jwk", key: { kty: "OKP", crv: "Ed25519", d: raw.subarray(0, 32).toString("base64url"), x: raw.subarray(32).toString("base64url") } })
    : createPrivateKey(secret);
  const head = b64url({ alg: pem ? "ES256" : "EdDSA", kid: id, typ: "JWT", nonce: randomBytes(16).toString("hex") });
  const claims = b64url({ sub: id, iss: "cdp", uris: [`${method} ${host}${path}`], iat: now, nbf: now, exp: now + 120 });
  const text = Buffer.from(`${head}.${claims}`);
  const sig = pem ? sign("sha256", text, { key, dsaEncoding: "ieee-p1363" }) : sign(null, text, key);
  return `${head}.${claims}.${sig.toString("base64url")}`;
}

export type CdpResult =
  | { kind: "paid"; tx: `0x${string}` }
  /** Coinbase looked at the payment and said no (bad payment, or a screened address). Never settle it another way. */
  | { kind: "refused"; why: string }
  /** No verdict: not reachable, key refused, rate limit. The payment may still have gone out, so check the chain. */
  | { kind: "unknown"; why: string };

export async function cdpSettle(paymentPayload: object, paymentRequirements: object): Promise<CdpResult> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`https://${HOST}${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cdpToken(keyId, keySecret, "POST", HOST, PATH)}` },
      body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    text = await res.text();
  } catch (e) {
    return { kind: "unknown", why: e instanceof Error ? `${e.name}: ${e.message}` : "no answer" };
  }
  logListing(res.headers.get("extension-responses"));
  let body: { success?: unknown; transaction?: unknown; errorReason?: unknown; errorMessage?: unknown } = {};
  try {
    body = JSON.parse(text) ?? {};
  } catch {}
  if (res.ok && body.success === true && typeof body.transaction === "string" && /^0x[0-9a-fA-F]{64}$/.test(body.transaction)) {
    return { kind: "paid", tx: body.transaction as `0x${string}` };
  }
  const why = String(body.errorReason ?? body.errorMessage ?? text).slice(0, 160);
  if (body.success === false || res.status === 403) return { kind: "refused", why: `${res.status} ${why}` };
  return { kind: "unknown", why: `${res.status} ${why}` };
}

/** Whether the Bazaar took the listing: success, processing or rejected. */
function logListing(header: string | null) {
  if (!header) return;
  try {
    const b = JSON.parse(Buffer.from(header, "base64").toString("utf8"))?.bazaar;
    if (b) console.log(`[x402] bazaar: ${String(b.status)}${b.rejectedReason ? ` (${String(b.rejectedReason).slice(0, 200)})` : ""}`);
  } catch {}
}
