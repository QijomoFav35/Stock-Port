/** GET /api/bridge/status?tx=&chain= → where a bridge tx is: waiting, done, refunded or failed. */
import { NextResponse, type NextRequest } from "next/server";
import { formatUnits } from "viem";
import { base } from "viem/chains";
import { bridgeChain, type BridgeState } from "@/lib/bridge";
import { LifiError, lifi } from "@/lib/lifi";

export const dynamic = "force-dynamic";

type Status = { status?: string; substatus?: string; sending?: { txHash?: string }; receiving?: { amount?: string; token?: { symbol?: string; decimals?: number } } };

export async function GET(req: NextRequest) {
  const tx = req.nextUrl.searchParams.get("tx") ?? "";
  const chain = Number(req.nextUrl.searchParams.get("chain"));
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx) || !bridgeChain(chain)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const say = (b: BridgeState) => NextResponse.json(b, { headers: { "cache-control": "no-store" } });
  try {
    const s = await lifi<Status>("status", { txHash: tx, fromChain: String(chain), toChain: String(base.id) }, 10_000);
    if (s.sending?.txHash?.toLowerCase() !== tx.toLowerCase()) return say({ state: "waiting" });
    if (s.status === "DONE" && s.substatus === "REFUNDED") return say({ state: "refunded" });
    if (s.status === "DONE") {
      const r = s.receiving;
      return say({ state: "done", received: r?.amount && r.token?.decimals !== undefined ? formatUnits(BigInt(r.amount), r.token.decimals) : undefined, symbol: r?.token?.symbol });
    }
    return say({ state: s.status === "FAILED" ? "failed" : "waiting" });
  } catch (e) {
    // Not indexed yet, or LI.FI is busy: the money is on its way either way.
    if (!(e instanceof LifiError)) console.warn(`[bridge] status: ${(e as Error).message}`);
    return say({ state: "waiting" });
  }
}
