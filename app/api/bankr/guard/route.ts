/**
 * GET /api/bankr/guard?wallet=0x…&action=arm|fund|withdraw|status&preset=balanced&usdc=20
 *
 * For agents like Bankr ("Guard my loan" from X): returns the exact txs to switch on, top up or empty
 * that wallet's Loan Guard, each as { to, data, value, chainId } with the Stock Port Builder Code.
 * Read-only: it signs and sends nothing. Same region handling as /api/bankr/loan.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { PlanError } from "@/lib/loanPlan";
import { buildGuardPlan } from "@/lib/guardPlan";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

const Query = z.object({
  wallet: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  action: z.enum(["arm", "fund", "withdraw", "status"]),
  preset: z.enum(["relaxed", "balanced", "tight"]).optional(),
  usdc: z.string().regex(/^(all|\d+(\.\d{1,6})?)$/i).optional(),
});

const CORS = { "access-control-allow-origin": "*", "cache-control": "no-store" };

export async function GET(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER)) && req.headers.get("sec-fetch-mode")) {
    return NextResponse.json({ ok: false, error: "geo_blocked", message: "Not available in the US, UK or other restricted regions." }, { status: 451, headers: CORS });
  }
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "bad_request", message: "Use ?wallet=0x…&action=arm|fund|withdraw|status&preset=relaxed|balanced|tight&usdc=20" },
      { status: 400, headers: CORS },
    );
  }
  const q = parsed.data;
  try {
    const plan = await buildGuardPlan({ wallet: getAddress(q.wallet.toLowerCase()), action: q.action, preset: q.preset, usdc: q.usdc });
    return NextResponse.json(plan, { headers: CORS });
  } catch (e) {
    if (e instanceof PlanError) return NextResponse.json({ ok: false, error: "refused", message: e.message }, { status: 422, headers: CORS });
    return NextResponse.json({ ok: false, error: "failed", message: logAndMask("bankr-guard", e) }, { status: 502, headers: CORS });
  }
}
