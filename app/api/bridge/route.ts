/**
 * POST /api/bridge: the bridge's backup way to LI.FI, for browsers that can't reach it or used up their own limit.
 *   { do: "quote", ask } | { do: "balances", payer } | { do: "state", tx, chainId, toChainId }
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress, type Address, type Hex } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { BridgeError, LifiError, bridgeChain, getBridgeBalances, getBridgeQuote, getBridgeState } from "@/lib/bridge";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/).transform((a) => getAddress(a) as Address);
const chainId = z.number().int().refine((n) => !!bridgeChain(n));
const Body = z.discriminatedUnion("do", [
  z.object({ do: z.literal("quote"), ask: z.object({ payer: addr, account: addr, chainId, token: addr, amount: z.string().regex(/^[1-9]\d{0,39}$/), toChainId: chainId, toToken: addr }) }),
  z.object({ do: z.literal("balances"), payer: addr }),
  z.object({ do: z.literal("state"), tx: z.string().regex(/^0x[0-9a-fA-F]{64}$/), chainId, toChainId: chainId }),
]);

export async function POST(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER))) return NextResponse.json({ error: "geo_blocked", message: "The bridge isn't available in your region." }, { status: 451 });
  const p = Body.safeParse(await readJson(req).catch(() => null));
  if (!p.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const b = p.data;
  const key = process.env.LIFI_API_KEY?.trim() || undefined;
  try {
    const out = b.do === "quote" ? await getBridgeQuote(b.ask, key) : b.do === "balances" ? await getBridgeBalances(b.payer, key) : await getBridgeState(b.tx as Hex, b.chainId, b.toChainId, key);
    return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof BridgeError) return NextResponse.json({ error: "no_route", message: e.message }, { status: 422 });
    if (e instanceof LifiError && e.status === 429) return NextResponse.json({ error: "busy", message: "The bridge is busy. Try again in a few minutes." }, { status: 503 });
    return NextResponse.json({ error: "failed", message: logAndMask("bridge", e, "Couldn't get a price. Try again.") }, { status: 502 });
  }
}
