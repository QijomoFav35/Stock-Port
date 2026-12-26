/**
 * POST /api/swap/sell
 * Body: { taker, basket? (basket id) | symbol? (one stock), pctBps (up to 10000, decimals allowed), attestNonUS: true, slippageBps? }
 * Returns the sells of that share of what the wallet holds, for the client to check (lib/txGuard.ts)
 * and send as one batch. The USDC goes straight back to the taker. See lib/sellQuote.ts.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { BASKET_IDS } from "@/lib/baskets";
import { RouteError, errText } from "@/lib/basketQuote";
import { quoteSell } from "@/lib/sellQuote";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    taker: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
    basket: z.preprocess((v) => (v === "mag7" ? "big7" : v), z.enum(BASKET_IDS)).optional(),
    symbol: z.string().regex(/^[A-Za-z0-9]{1,12}$/).optional(),
    pctBps: z.number().positive().max(10_000),
    attestNonUS: z.literal(true),
    slippageBps: z.number().int().min(10).max(500).optional(),
    holder: z.enum(["wallet", "vault"]).optional(),
  })
  .refine((b) => Boolean(b.basket) !== Boolean(b.symbol), { message: "Send a basket or a symbol, not both." });

export async function POST(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER))) {
    return NextResponse.json({ error: "geo_blocked" }, { status: 451 });
  }
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request", issues: parsed.error.issues }, { status: 400 });
  }
  try {
    const q = await quoteSell({
      basketId: parsed.data.basket,
      symbol: parsed.data.symbol,
      pctBps: parsed.data.pctBps,
      taker: getAddress(parsed.data.taker),
      slippageBps: parsed.data.slippageBps,
      holder: parsed.data.holder,
    });
    return NextResponse.json(q);
  } catch (e) {
    if (e instanceof RouteError) return NextResponse.json(e.body, { status: e.status });
    console.warn(`[sell] ${errText(e)}`);
    return NextResponse.json({ error: "sell_failed", message: logAndMask("sell", e) }, { status: 502 });
  }
}
