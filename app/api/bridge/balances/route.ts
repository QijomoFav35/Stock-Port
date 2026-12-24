/** GET /api/bridge/balances?address= → what this wallet holds on the chains it can bridge from (public onchain data). */
import { NextResponse, type NextRequest } from "next/server";
import { createPublicClient, erc20Abi, formatUnits, getAddress, http, isAddress, isAddressEqual, zeroAddress, type Address } from "viem";
import { BRIDGE_CHAINS, type BridgeBalance, type BridgeBalances, type BridgeChain } from "@/lib/bridge";
import { publicClient } from "@/lib/publicClient";
import { lifi } from "@/lib/lifi";

export const dynamic = "force-dynamic";

const clientFor = (x: BridgeChain) => createPublicClient({ chain: x.chain, transport: http(x.rpc, { timeout: 6_000, retryCount: 1 }) });
const clients = new Map<number, ReturnType<typeof clientFor>>();

const PRICE_MS = 5 * 60_000;
const prices = new Map<number, { usd: number; at: number }>();
async function nativeUsd(x: BridgeChain): Promise<number> {
  const hit = prices.get(x.id);
  if (hit && Date.now() - hit.at < PRICE_MS) return hit.usd;
  const usd = Number((await lifi<{ priceUSD?: string }>("token", { chain: String(x.id), token: zeroAddress }, 6_000)).priceUSD ?? 0);
  prices.set(x.id, { usd, at: Date.now() });
  return usd;
}

async function read(x: BridgeChain, account: Address): Promise<{ items: BridgeBalance[]; native: bigint }> {
  const client = clients.get(x.id) ?? clientFor(x);
  clients.set(x.id, client);
  const erc = x.tokens.filter((k) => !isAddressEqual(k.address, zeroAddress));
  const [amounts, native] = await Promise.all([
    client.multicall({ allowFailure: false, contracts: erc.map((k) => ({ address: k.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [account] as const })) }),
    client.getBalance({ address: account }),
  ]);
  const price = native > 0n ? await nativeUsd(x).catch(() => 0) : 0;
  const items = x.tokens.map((k) => {
    const isNative = isAddressEqual(k.address, zeroAddress);
    const raw = isNative ? native : amounts[erc.indexOf(k)];
    return { chainId: x.id, symbol: k.symbol, address: k.address, amount: raw.toString(), usd: Number(formatUnits(raw, k.decimals)) * (isNative ? price : 1) };
  });
  return { items: items.filter((i) => i.usd >= 0.5), native };
}

export async function GET(req: NextRequest) {
  const a = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(a)) return NextResponse.json({ error: "bad_address" }, { status: 400 });
  const account = getAddress(a);
  const [found, eth] = await Promise.all([
    Promise.allSettled(BRIDGE_CHAINS.map((x) => read(x, account))),
    publicClient.getBalance({ address: account }).catch(() => null),
  ]);
  const out: BridgeBalances = { items: [], gas: {}, baseEth: eth?.toString() ?? null, missing: [] };
  found.forEach((r, i) => {
    const x = BRIDGE_CHAINS[i];
    if (r.status === "rejected") return void out.missing.push(x.name);
    out.items.push(...r.value.items);
    out.gas[x.id] = r.value.native.toString();
  });
  out.items.sort((p, q) => q.usd - p.usd);
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
