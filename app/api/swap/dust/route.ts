/**
 * Dust Sweep.
 * GET  /api/swap/dust?wallet=0x…  → { enabled, tokens, hidden }  priced dust in the wallet, biggest first.
 * POST /api/swap/dust  { taker, attestNonUS: true, basketId?, slippageBps?, items: [{ token, symbol, amount, usd }] }
 *      → DustQuote: per-token 0x sell (or the reason it was skipped) plus the basket buy (lib/dust.ts).
 * Under /api/swap, so middleware.ts geo-blocks it (451) and rate-limits it like the other trade routes.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { BASKET_IDS } from "@/lib/baskets";
import { RouteError } from "@/lib/basketQuote";
import { DustError, MAX_DUST_TOKENS, dustEnabled, quoteDust, scanDust } from "@/lib/dust";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/);

export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  if (!addr.safeParse(wallet).success) return NextResponse.json({ error: "bad_wallet" }, { status: 400 });
  try {
    const { tokens, hidden } = await scanDust(getAddress(wallet));
    return NextResponse.json({ enabled: dustEnabled(), tokens, hidden });
  } catch (e) {
    return NextResponse.json({ error: "scan_failed", message: logAndMask("dust-scan", e) }, { status: 502 });
  }
}

const Body = z.object({
  taker: addr,
  attestNonUS: z.literal(true),
  basketId: z.preprocess((v) => (v === "mag7" ? "big7" : v), z.enum(BASKET_IDS)).optional(),
  slippageBps: z.number().int().min(10).max(500).optional(),
  items: z
    .array(
      z.object({
        token: addr,
        symbol: z.string().max(16),
        amount: z.string().regex(/^\d{1,78}$/),
        usd: z.number().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(MAX_DUST_TOKENS),
});

export async function POST(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER))) return NextResponse.json({ error: "geo_blocked" }, { status: 451 });
  if (!dustEnabled()) {
    return NextResponse.json({ error: "dust_off", message: "Dust Sweep isn't switched on yet." }, { status: 503 });
  }
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request", issues: parsed.error.issues }, { status: 400 });
  const { taker, basketId, slippageBps, items } = parsed.data;
  try {
    const q = await quoteDust({
      taker: getAddress(taker),
      basketId,
      slippageBps,
      items: items.map((i) => ({ token: getAddress(i.token), symbol: i.symbol, amount: BigInt(i.amount), usd: i.usd })),
    });
    return NextResponse.json(q);
  } catch (e) {
    if (e instanceof DustError) return NextResponse.json({ error: "too_little", message: e.message, legs: e.legs }, { status: 422 });
    if (e instanceof RouteError) return NextResponse.json(e.body, { status: e.status });
    return NextResponse.json({ error: "quote_failed", message: logAndMask("dust-quote", e) }, { status: 502 });
  }
}
