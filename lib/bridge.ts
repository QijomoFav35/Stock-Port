/**
 * Move tokens between networks through LI.FI (li.fi), which compares bridges and builds one tx on the network the money is on.
 * Balances and prices come from LI.FI straight to the visitor's browser, so its limits count per visitor, not for the
 * whole site. When the browser can't reach LI.FI, our server asks instead (app/api/bridge). Nothing LI.FI answers is
 * trusted: checkBridgeTx reads every tx before the wallet opens.
 */
import { decodeAbiParameters, getAddress, isAddress, isAddressEqual, toHex, zeroAddress, type Address, type Hex } from "viem";
import { BASE_CHAIN, BRIDGE_CHAINS, type BridgeChain } from "@/lib/bridgeChains";

export { BASE_CHAIN, BRIDGE_CHAINS, type BridgeChain };
export const ALL_CHAINS = [BASE_CHAIN, ...BRIDGE_CHAINS];
export const bridgeChain = (id: number) => ALL_CHAINS.find((x) => x.id === id);
export const nativeOf = (x: BridgeChain): Address => x.native ?? zeroAddress;

export type BridgeBalance = { chainId: number; symbol: string; address: Address; decimals: number; amount: string; usd: number; logo?: string };
/** gas: networks where the wallet holds the network's own coin. */
export type BridgeBalances = { items: BridgeBalance[]; gas: number[] };
/**
 * From `chainId` to `toChainId`, never the same one. `payer` signs and pays, `account` receives. They are the
 * same unless an email wallet is topped up.
 */
export type BridgeAsk = { payer: Address; account: Address; chainId: number; token: Address; amount: string; toChainId: number; toToken: Address };
/** Two different networks from our list, and what arrives is a token we list. */
export function askOk(a: BridgeAsk): boolean {
  const to = bridgeChain(a.toChainId);
  if (!bridgeChain(a.chainId) || !to || a.chainId === a.toChainId) return false;
  return isAddressEqual(a.toToken, nativeOf(to)) || to.tokens.some((t) => isAddressEqual(t.address, a.toToken));
}
export type BridgeQuote = BridgeAsk & {
  toAmount: string;
  toAmountMin: string;
  inUsd: number;
  outUsd: number;
  gasUsd: number;
  seconds: number;
  tx: { to: Address; data: Hex; value: Hex };
};
export type BridgeState = { state: "waiting" | "done" | "refunded" | "failed"; received?: string; symbol?: string };

/** Something to tell the person as it is. */
export class BridgeError extends Error {}
export class BridgeCheckError extends BridgeError {
  constructor(reason: string) {
    super(`Stopped for your safety: ${reason}. Nothing was sent to your wallet.`);
  }
}

/** Every LI.FI bridge call starts with this struct. */
const BRIDGE_DATA = [
  {
    type: "tuple",
    components: [
      { name: "transactionId", type: "bytes32" },
      { name: "bridge", type: "string" },
      { name: "integrator", type: "string" },
      { name: "referrer", type: "address" },
      { name: "sendingAssetId", type: "address" },
      { name: "receiver", type: "address" },
      { name: "minAmount", type: "uint256" },
      { name: "destinationChainId", type: "uint256" },
      { name: "hasSourceSwaps", type: "bool" },
      { name: "hasDestinationCall", type: "bool" },
    ],
  },
] as const;

/** LI.FI's own contract, the exact amount, the right network at the end and the right wallet as receiver. */
export function checkBridgeTx(tx: { to: Address; data: Hex; value: Hex }, want: Pick<BridgeAsk, "chainId" | "token" | "account" | "toChainId"> & { amount: bigint }) {
  const x = bridgeChain(want.chainId);
  if (!x || !isAddressEqual(tx.to, x.contract)) throw new BridgeCheckError("the bridge pointed at an unknown contract");
  const native = isAddressEqual(want.token, zeroAddress);
  if (BigInt(tx.value) !== (native ? want.amount : 0n)) throw new BridgeCheckError("the bridge asked for a different amount");
  let d;
  try {
    [d] = decodeAbiParameters(BRIDGE_DATA, `0x${tx.data.slice(10)}`);
  } catch {
    throw new BridgeCheckError("the bridge call can't be read");
  }
  if (d.destinationChainId !== BigInt(want.toChainId)) throw new BridgeCheckError("the bridge ends on another network");
  if (!isAddressEqual(d.receiver, want.account)) throw new BridgeCheckError("the money would go to another address");
  if (d.hasDestinationCall) throw new BridgeCheckError("the bridge runs extra steps on the way");
}

// LI.FI's API, the same calls from the browser and from our server.

const API = "https://li.quest/v1";
export class LifiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export async function lifi<T>(path: string, params: Record<string, string>, opts: { key?: string; timeout?: number } = {}): Promise<T> {
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: opts.key ? { "x-lifi-api-key": opts.key } : {},
    signal: AbortSignal.timeout(opts.timeout ?? 25_000),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new LifiError(res.status, j.message ?? `LI.FI ${res.status}`);
  return j as T;
}

type LifiQuote = {
  action: { fromChainId: number; toChainId: number; fromAmount: string; fromToken: { address: Address }; toToken: { address: Address } };
  estimate: { toAmount: string; toAmountMin: string; approvalAddress?: Address; executionDuration: number; fromAmountUSD: string; toAmountUSD: string; gasCosts?: { amountUSD?: string }[] };
  transactionRequest?: { to: Address; data: Hex; value?: string; chainId: number };
};

export async function getBridgeQuote(ask: BridgeAsk, key?: string): Promise<BridgeQuote> {
  const x = bridgeChain(ask.chainId);
  if (!x || !askOk(ask)) throw new BridgeError("That route isn't supported.");
  let q: LifiQuote;
  try {
    q = await lifi<LifiQuote>(
      "quote",
      { fromChain: String(x.id), toChain: String(ask.toChainId), fromToken: ask.token, toToken: ask.toToken, fromAmount: ask.amount, fromAddress: ask.payer, toAddress: ask.account, slippage: "0.005", order: "FASTEST", allowDestinationCall: "false" },
      { key },
    );
  } catch (e) {
    if (e instanceof LifiError && e.status === 404) throw new BridgeError("No route for this amount right now. Try a bigger amount.");
    throw e;
  }
  const { action: a, estimate: e, transactionRequest: r } = q;
  if (!r || r.chainId !== x.id || a.fromChainId !== x.id || a.toChainId !== ask.toChainId || a.fromAmount !== ask.amount || !isAddressEqual(a.fromToken.address, ask.token)) {
    throw new BridgeCheckError("the route doesn't match your request");
  }
  if (!isAddressEqual(a.toToken.address, ask.toToken)) throw new BridgeCheckError("the route ends in another token");
  if (!isAddressEqual(ask.token, zeroAddress) && (!e.approvalAddress || !isAddressEqual(e.approvalAddress, x.contract))) throw new BridgeCheckError("approval to an unknown contract");
  const tx = { to: r.to, data: r.data, value: toHex(BigInt(r.value ?? "0")) };
  checkBridgeTx(tx, { ...ask, amount: BigInt(ask.amount) });
  const inUsd = Number(e.fromAmountUSD);
  const outUsd = Number(e.toAmountUSD);
  if (!(outUsd >= inUsd * 0.9)) throw new BridgeError("Fees would take too much of this amount. Try a bigger one.");
  const gasUsd = (e.gasCosts ?? []).reduce((s, g) => s + Number(g.amountUSD ?? 0), 0);
  return { ...ask, toAmount: e.toAmount, toAmountMin: e.toAmountMin, inUsd, outUsd, gasUsd, seconds: e.executionDuration, tx };
}

type LifiToken = { address: string; symbol: string; decimals: number; amount: string; priceUSD?: string; verificationStatus?: string; logoURI?: string };

/** Every verified token worth $1 or more, on every network in the list, biggest first. */
export async function getBridgeBalances(payer: Address, key?: string): Promise<BridgeBalances> {
  const r = await lifi<{ balances?: Record<string, LifiToken[]> }>(`wallets/${payer}/balances`, { extended: "true" }, { key });
  const out: BridgeBalances = { items: [], gas: [] };
  for (const x of ALL_CHAINS) {
    for (const t of r.balances?.[x.id] ?? []) {
      if (!isAddress(t.address, { strict: false }) || !/^\d+$/.test(t.amount) || t.amount === "0") continue;
      const address = getAddress(t.address);
      const native = isAddressEqual(address, nativeOf(x));
      if (native) out.gas.push(x.id);
      const usd = (Number(t.amount) / 10 ** t.decimals) * Number(t.priceUSD ?? 0);
      // Unverified tokens are mostly spam with made-up prices. On Base the card moves ETH and USDC; stocks have Sell.
      if (x.id === BASE_CHAIN.id && !native && !isAddressEqual(address, x.tokens[0].address)) continue;
      if (usd >= 1 && (native || t.verificationStatus === "verified")) out.items.push({ chainId: x.id, symbol: t.symbol.slice(0, 12), address, decimals: t.decimals, amount: t.amount, usd, logo: t.logoURI?.startsWith("https://") ? t.logoURI : undefined });
    }
  }
  out.items.sort((a, b) => b.usd - a.usd);
  return out;
}

type LifiStatus = { status?: string; substatus?: string; sending?: { txHash?: string }; receiving?: { amount?: string; token?: { symbol?: string; decimals?: number } } };

export async function getBridgeState(tx: Hex, chainId: number, toChainId: number, key?: string): Promise<BridgeState> {
  const s = await lifi<LifiStatus>("status", { txHash: tx, fromChain: String(chainId), toChain: String(toChainId) }, { key, timeout: 10_000 });
  if (s.sending?.txHash?.toLowerCase() !== tx.toLowerCase()) return { state: "waiting" };
  if (s.status === "DONE" && s.substatus === "REFUNDED") return { state: "refunded" };
  if (s.status === "DONE") {
    const t = s.receiving;
    return { state: "done", received: t?.amount && t.token?.decimals !== undefined ? String(Number(t.amount) / 10 ** t.token.decimals) : undefined, symbol: t?.token?.symbol };
  }
  return { state: s.status === "FAILED" ? "failed" : "waiting" };
}
