/**
 * One paid GET route for AI agents. Two ways to pay, offered in the same 402 answer:
 *  - x402 (lib/x402.ts): sign a USDC authorization, repeat with PAYMENT-SIGNATURE or X-PAYMENT. Any x402 client works.
 *  - Spend Agent (lib/paywall.ts): pay with USDC borrowed against stocks, repeat with X-PAYMENT: <tx hash>.
 * A request without payment always gets the 402, before its inputs are checked: directories probe that way.
 * With a payment, the answer is made first and the money is taken after, so an agent never pays for an error.
 */
import { NextResponse, type NextRequest } from "next/server";
import { parseUnits } from "viem";
import { PAYWALL_ON, paymentRequired, verifyPayment } from "@/lib/paywall";
import { X402_ON, isX402Header, settleX402, settlementHeaders, x402Required } from "@/lib/x402";
import { service, type ServiceId } from "@/lib/agentServices";
import { SITE_URL } from "@/lib/briefInfo";
import { logAndMask } from "@/lib/safeError";

/** Said to the agent as it is, and nothing is charged. */
export class NoAnswer extends Error {
  constructor(message: string, public status = 503) {
    super(message);
  }
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "payment-signature, x-payment", "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE", "cache-control": "no-store" };
export const paidOptions = () => new NextResponse(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET, OPTIONS" } });

export function paidGet(id: ServiceId, answer: (q: URLSearchParams) => Promise<object>) {
  const s = service(id);
  const price = parseUnits(s.usd, 6);
  // The public address, not the one behind the host's proxy: directories check that it matches.
  const offer = () => x402Required(`${SITE_URL}${s.path}`, s.description, s, price);
  return async (req: NextRequest) => {
    const say = (body: object, status: number, headers: Record<string, string> = {}) => NextResponse.json(body, { status, headers: { ...CORS, ...headers } });
    if (!PAYWALL_ON && !X402_ON) return say({ error: "not_configured", message: "Payments aren't switched on yet." }, 503);
    const pay = (req.headers.get("payment-signature") || req.headers.get("x-payment") || "").trim();
    if (!pay) {
      const x = X402_ON ? offer() : undefined;
      return say({ ...(x?.v1 ?? { error: "payment_required" }), ...(PAYWALL_ON ? { spendAgent: paymentRequired(s.tag, s.path, s.description, price) } : {}) }, 402, {
        ...(x ? { "PAYMENT-REQUIRED": x.header } : {}),
        "x-payment-required": X402_ON ? "x402" : "spend-agent",
      });
    }
    try {
      const body = await answer(req.nextUrl.searchParams);
      if (isX402Header(pay)) {
        if (!X402_ON) return say({ error: "payment_invalid", message: "x402 isn't switched on yet; pay with the Spend Agent." }, 402);
        const paid = await settleX402(pay, price, offer().v2);
        if (!paid.ok) return say({ x402Version: paid.version, error: "payment_invalid", message: paid.why }, 402);
        console.log(`[paid] ${id} ${s.usd} USDC by x402 ${paid.tx}`);
        return say({ paidBy: paid.payer, via: "x402", ...body }, 200, settlementHeaders(paid, price));
      }
      const v = await verifyPayment(pay, s.tag, price);
      if (!v.ok) return say({ error: "payment_invalid", message: v.why }, 402);
      console.log(`[paid] ${id} ${s.usd} USDC by Spend Agent`);
      return say({ paidBy: v.user, via: "spend-agent", ...body }, 200);
    } catch (e) {
      if (e instanceof NoAnswer) return say({ error: "no_answer", message: `${e.message} You were not charged.` }, e.status);
      return say({ error: "failed", message: logAndMask(`paid-${id}`, e) }, 502);
    }
  };
}
