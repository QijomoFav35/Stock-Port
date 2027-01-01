/**
 * Swap between ETH and USDC on Base, for wallets that hold one and need the other.
 * POST /api/swap/token { taker, from: "ETH" | "USDC", amount } (amount in base units, as a string)
 *   → { sellAmount, buyAmount, minBuyAmount, ethUsd?, call, approval? }   (ethUsd: Chainlink, to work out the price impact)
 * 0x AllowanceHolder quote, server-side so the key stays here. Under /api/swap, so middleware.ts geo-blocks
 * and rate-limits it like the other trade routes.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress, isAddressEqual, type Address } from "viem";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { USDC_BASE } from "@/lib/constants";
import { getZeroExQuote } from "@/lib/zeroEx";
import { ethUsd } from "@/lib/ethPrice";
import { KNOWN_CONTRACTS } from "@/lib/txGuard";
import { logAndMask } from "@/lib/safeError";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

/** 0x's address for the chain's native coin (ETH on Base). */
const NATIVE: Address = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/);
const Body = z.object({
  taker: addr,
  from: z.enum(["ETH", "USDC"]),
  amount: z.string().regex(/^\d{1,40}$/),
});

export async function POST(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER))) return NextResponse.json({ error: "geo_blocked" }, { status: 451 });
  if (!process.env.ZEROX_API_KEY) return NextResponse.json({ error: "swap_off", message: "Swaps aren't switched on yet." }, { status: 503 });
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { from } = parsed.data;
  const taker = getAddress(parsed.data.taker);
  const sellAmount = BigInt(parsed.data.amount);
  if (sellAmount <= 0n) return NextResponse.json({ error: "bad_amount", message: "Enter an amount." }, { status: 400 });
  const sellToken = from === "ETH" ? NATIVE : USDC_BASE;
  const buyToken = from === "ETH" ? USDC_BASE : NATIVE;
  try {
    const [q, eth] = await Promise.all([getZeroExQuote({ sellToken, buyToken, sellAmount, taker, slippageBps: 100 }), ethUsd()]);
    if (!q.liquidityAvailable) return NextResponse.json({ error: "no_route", message: "No route for this amount right now." }, { status: 422 });
    const holder = KNOWN_CONTRACTS.zeroExAllowanceHolder.address;
    // Only ever send the user to 0x's AllowanceHolder, and only ever approve that contract.
    if (!isAddressEqual(q.transaction.to, holder)) throw new Error(`unexpected swap target ${q.transaction.to}`);
    const value = BigInt(q.transaction.value || "0");
    if (from === "USDC" && value !== 0n) throw new Error("USDC sell must not send ETH");
    if (from === "ETH" && value !== sellAmount) throw new Error("ETH sell must send exactly the amount");
    return NextResponse.json({
      sellAmount: q.sellAmount,
      buyAmount: q.buyAmount,
      minBuyAmount: q.minBuyAmount,
      ethUsd: eth,
      call: { to: q.transaction.to, data: q.transaction.data, value: "0x" + value.toString(16) },
      approval: from === "USDC" ? { token: USDC_BASE, spender: holder, amount: sellAmount.toString() } : undefined,
    });
  } catch (e) {
    return NextResponse.json({ error: "quote_failed", message: logAndMask("token-swap", e, "Couldn't get a price. Try again.") }, { status: 502 });
  }
}
