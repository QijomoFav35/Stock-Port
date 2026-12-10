/**
 * POST /api/rpc: read-only JSON-RPC proxy for the browser, so the RPC key stays on the server.
 * Only read methods pass (no eth_sendRawTransaction, no debug/trace, no logs scans). Rate-limited per IP
 * in middleware.ts.
 */
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const READ_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_call",
  "eth_estimateGas",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
]);
const PUBLIC_RPC = "https://mainnet.base.org";
const MAX_BODY = 256_000;
const MAX_BATCH = 20;

type RpcReq = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Only our own pages may use the proxy: same-origin fetches, or an Origin that matches this host. */
function fromOurSite(req: NextRequest): boolean {
  if (req.headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    const site = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : "";
    return host === req.headers.get("host") || host === req.nextUrl.host || (site !== "" && (host === site || host === "www." + site || "www." + host === site));
  } catch {
    return false;
  }
}

/** True when the body holds an error from the provider itself, not a contract revert. */
function providerError(text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return true;
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return items.some((r) => {
    const e = (r as { error?: { code?: unknown; message?: unknown } })?.error;
    if (!e) return false;
    const msg = typeof e.message === "string" ? e.message : "";
    return e.code !== 3 && !/revert/i.test(msg);
  });
}

export async function POST(req: NextRequest) {
  if (!fromOurSite(req)) return NextResponse.json(rpcError(null, -32600, "Not allowed"), { status: 403 });
  const upstream = process.env.BASE_RPC_URL || PUBLIC_RPC;
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json(rpcError(null, -32600, "Request too large"), { status: 413 });
  let body: RpcReq | RpcReq[];
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > MAX_BATCH) return NextResponse.json(rpcError(null, -32600, "Bad batch size"), { status: 400 });
  for (const c of calls) {
    if (!c || typeof c !== "object" || typeof c.method !== "string" || !READ_METHODS.has(c.method)) {
      return NextResponse.json(rpcError(c?.id, -32601, "Method not allowed"), { status: 400 });
    }
    if (c.params !== undefined && !Array.isArray(c.params)) return NextResponse.json(rpcError(c.id, -32602, "Invalid params"), { status: 400 });
  }
  const clean = calls.map((c) => ({ jsonrpc: "2.0", id: c.id ?? 1, method: c.method, params: c.params ?? [] }));
  const payload = JSON.stringify(Array.isArray(body) ? clean : clean[0]);
  const send = (url: string) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  try {
    let res = await send(upstream).catch(() => undefined);
    // Key refused, rate-limited or down: fall back to the public Base RPC so reads keep working.
    if ((!res || !res.ok) && upstream !== PUBLIC_RPC) {
      console.warn(`[rpc] primary RPC failed (${res?.status ?? "network"}), using public RPC`);
      res = await send(PUBLIC_RPC);
    }
    if (!res) throw new Error("no response");
    let text = await res.text();
    // Some providers answer 200 with an error inside the JSON-RPC body (rate limits, plan limits, -32003 and the like).
    // Retry those on the public RPC. A contract revert is a real answer, so it is passed through as is.
    if (upstream !== PUBLIC_RPC && providerError(text)) {
      console.warn(`[rpc] primary RPC error in body, using public RPC: ${text.slice(0, 200)}`);
      const alt = await send(PUBLIC_RPC).catch(() => undefined);
      if (alt?.ok) {
        res = alt;
        text = await alt.text();
      }
    }
    return new NextResponse(text, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (e) {
    console.error("[rpc] upstream failed", e);
    return NextResponse.json(rpcError(Array.isArray(body) ? null : body.id, -32603, "Upstream RPC unavailable"), { status: 502 });
  }
}
