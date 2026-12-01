/**
 * GET /api/agent/spend?wallet=0x…&action=status|setup|pay|stop
 *
 * Spend Agent for agents and the /agent page: pay with your stocks without selling them.
 *  - status: rules, LTV, room left, recent payments, and what a 10/20/30% drop would do
 *  - setup:  &agent=0x…&minHealth=1.7&maxPerPay=20&dailyCap=50[&allowance=200][&payees=0x…,0x…][&on=1]
 *            payees is the full list (omit to keep it); allowance only when changing Aave's limit
 *  - pay:    &agent=0x…&payee=0x…&usdc=5&memo=x402 call   (the agent sends the returned tx)
 *  - stop:   switch it off and set the Aave limit to $0
 * Read-only: it signs and sends nothing. Same region handling as /api/bankr/loan.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress, type Address } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { PlanError } from "@/lib/loanPlan";
import { buildSpendPay, buildSpendSetup, buildSpendStop, getSpendStatus } from "@/lib/spendPlan";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/);
const money = z.string().regex(/^\d+(\.\d{1,6})?$/);
const Query = z.object({
  wallet: addr,
  action: z.enum(["status", "setup", "pay", "stop"]),
  agent: addr.optional(),
  minHealth: z.coerce.number().min(1.3).max(10).optional(),
  maxPerPay: money.optional(),
  dailyCap: money.optional(),
  allowance: money.optional(),
  payees: z.string().max(900).optional(),
  payee: addr.optional(),
  usdc: money.optional(),
  memo: z.string().max(64).optional(),
  on: z.enum(["0", "1"]).optional(),
  revokeTaker: z.enum(["0", "1"]).optional(),
});

const CORS = { "access-control-allow-origin": "*", "cache-control": "no-store" };
const norm = (a: string) => getAddress(a.toLowerCase()) as Address;

export async function GET(req: NextRequest) {
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "bad_request", message: "Use ?wallet=0x…&action=status|setup|pay|stop (see /bankr/skill.md)" },
      { status: 400, headers: CORS },
    );
  }
  const q = parsed.data;
  // Reading status is fine anywhere; building txs follows the trading region rules.
  if (q.action !== "status" && isTradingBlocked(req.headers.get(GEO_HEADER)) && req.headers.get("sec-fetch-mode")) {
    return NextResponse.json({ ok: false, error: "geo_blocked", message: "Not available in the US, UK or other restricted regions." }, { status: 451, headers: CORS });
  }
  const wallet = norm(q.wallet);
  try {
    if (q.action === "status") return NextResponse.json(await getSpendStatus(wallet), { headers: CORS });
    if (q.action === "stop") return NextResponse.json(await buildSpendStop(wallet, q.revokeTaker === "1"), { headers: CORS });
    if (q.action === "setup") {
      if (!q.minHealth || !q.maxPerPay || !q.dailyCap) throw new PlanError("Setup needs minHealth, maxPerPay and dailyCap (and allowance the first time).");
      const payees = q.payees === undefined ? undefined : q.payees.split(",").map((s) => s.trim()).filter(Boolean);
      if (payees?.some((p) => !/^0x[a-fA-F0-9]{40}$/.test(p))) throw new PlanError("Payees must be 0x addresses separated by commas.");
      const plan = await buildSpendSetup({
        wallet,
        agent: q.agent ? norm(q.agent) : wallet,
        minHealth: q.minHealth,
        maxPerPay: q.maxPerPay,
        dailyCap: q.dailyCap,
        allowance: q.allowance,
        payees: payees?.map(norm),
        on: q.on === undefined ? undefined : q.on === "1",
      });
      return NextResponse.json(plan, { headers: CORS });
    }
    if (!q.payee || !q.usdc) throw new PlanError("Pay needs payee and usdc.");
    const plan = await buildSpendPay({ wallet, agent: q.agent ? norm(q.agent) : wallet, payee: norm(q.payee), usdc: q.usdc, memo: q.memo });
    return NextResponse.json(plan, { headers: CORS });
  } catch (e) {
    if (e instanceof PlanError) return NextResponse.json({ ok: false, error: "refused", message: e.message }, { status: 422, headers: CORS });
    return NextResponse.json({ ok: false, error: "failed", message: logAndMask("agent-spend", e) }, { status: 502, headers: CORS });
  }
}
