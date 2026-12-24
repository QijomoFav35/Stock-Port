/**
 * POST /api/bridge/quote { account, chainId, token, amount, receive } → BridgeQuote
 * One route from another chain to USDC or ETH on Base, checked before it is returned (lib/bridge.ts).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAddress, isAddressEqual, toHex, zeroAddress, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import { USDC_BASE } from "@/lib/constants";
import { BridgeCheckError, LIFI_DIAMOND, bridgeChain, checkBridgeTx, type BridgeQuote } from "@/lib/bridge";
import { LifiError, lifi } from "@/lib/lifi";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

const addr = z.string().regex(/^0x[a-fA-F0-9]{40}$/);
const Body = z.object({ account: addr, chainId: z.number().int(), token: addr, amount: z.string().regex(/^[1-9]\d{0,39}$/), receive: z.enum(["USDC", "ETH"]) });

type Quote = {
  action: { fromChainId: number; toChainId: number; fromAmount: string; toToken: { address: Address } };
  estimate: { toAmount: string; toAmountMin: string; approvalAddress?: Address; executionDuration: number; fromAmountUSD: string; toAmountUSD: string; gasCosts?: { amountUSD?: string }[] };
  transactionRequest?: { to: Address; data: Hex; value?: string; chainId: number };
};

export async function POST(req: NextRequest) {
  if (isTradingBlocked(req.headers.get(GEO_HEADER))) return NextResponse.json({ error: "geo_blocked" }, { status: 451 });
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { chainId, amount, receive } = p.data;
  const account = getAddress(p.data.account);
  const token = bridgeChain(chainId)?.tokens.find((x) => isAddressEqual(x.address, p.data.token as Address))?.address;
  if (!token) return NextResponse.json({ error: "bad_token" }, { status: 400 });
  const toToken = receive === "USDC" ? USDC_BASE : zeroAddress;
  try {
    const q = await lifi<Quote>("quote", {
      fromChain: String(chainId), toChain: String(base.id), fromToken: token, toToken, fromAmount: amount,
      fromAddress: account, toAddress: account, slippage: "0.005", order: "FASTEST",
    });
    const e = q.estimate;
    const r = q.transactionRequest;
    if (!r || r.chainId !== chainId || q.action.fromChainId !== chainId || q.action.toChainId !== base.id || q.action.fromAmount !== amount) throw new BridgeCheckError("the route doesn't match your request");
    if (!isAddressEqual(q.action.toToken.address, toToken)) throw new BridgeCheckError("the route ends in another token");
    if (!isAddressEqual(token, zeroAddress) && (!e.approvalAddress || !isAddressEqual(e.approvalAddress, LIFI_DIAMOND))) throw new BridgeCheckError("approval to an unknown contract");
    const tx = { to: r.to, data: r.data, value: toHex(BigInt(r.value ?? "0")) };
    checkBridgeTx(tx, { token, amount: BigInt(amount), account });
    const inUsd = Number(e.fromAmountUSD);
    const outUsd = Number(e.toAmountUSD);
    if (!(outUsd >= inUsd * 0.9)) return NextResponse.json({ error: "too_costly", message: "Fees would take too much of this amount. Try a bigger one." }, { status: 422 });
    return NextResponse.json({
      chainId, token, amount, receive, toAmount: e.toAmount, toAmountMin: e.toAmountMin, inUsd, outUsd,
      gasUsd: (e.gasCosts ?? []).reduce((s, g) => s + Number(g.amountUSD ?? 0), 0),
      seconds: e.executionDuration, tx,
    } satisfies BridgeQuote);
  } catch (e) {
    if (e instanceof LifiError && e.status === 404) return NextResponse.json({ error: "no_route", message: "No route for this amount right now. Try a bigger amount." }, { status: 422 });
    if (e instanceof LifiError && e.status === 429) {
      console.warn("[bridge] LI.FI limit reached. LIFI_API_KEY raises it");
      return NextResponse.json({ error: "busy", message: "The bridge is busy. Try again in a few minutes." }, { status: 503 });
    }
    return NextResponse.json({ error: "quote_failed", message: logAndMask("bridge", e, "Couldn't get a price. Try again.") }, { status: 502 });
  }
}
