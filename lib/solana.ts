/**
 * Bridge from Solana to Base through LI.FI, in the visitor's browser. Every quote is read by lib/solanaTx.ts and run on
 * a node without sending it, before anyone sees a price. The other networks are in lib/bridge.ts.
 */
import { zeroAddress, type Address } from "viem";
import { BASE_CHAIN, BridgeCheckError, BridgeError, LifiError, bridgeChain, lifi, type BridgeState } from "@/lib/bridge";
import { SOL_CHAIN_ID, SOL_COSTS, SOL_NATIVE, SOL_USDC, SolanaCheckError, checkDryRun, checkSolanaTx, readTable, readTx, tokenAccount, type DryRun } from "@/lib/solanaTx";

export const SOLANA = {
  id: SOL_CHAIN_ID,
  name: "Solana",
  coin: "SOL",
  explorer: "https://solscan.io",
  logo: "/networks/solana.svg",
  tokens: [
    { symbol: "USDC", address: SOL_USDC, decimals: 6 },
    { symbol: "SOL", address: SOL_NATIVE, decimals: 9 },
  ],
};
/** Kept back by Max, and needed for the network fee and small account deposits. */
export const KEEP_SOL = SOL_COSTS;

/** `payer` is a Solana wallet, `account` the person's own wallet on Base. */
export type SolanaAsk = { payer: string; account: Address; chainId: number; token: string; amount: string; toChainId: number; toToken: Address };
export type SolanaQuote = SolanaAsk & { toAmount: string; toAmountMin: string; inUsd: number; outUsd: number; seconds: number; tx: Uint8Array };

/** Free nodes that answer browsers. The next one is asked when one fails. */
const NODES = ["https://solana-rpc.publicnode.com", "https://solana.api.pocket.network"];
class NodeSaidNo extends Error {}
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let last: unknown;
  for (const url of NODES) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(9_000), cache: "no-store" });
      const j = (await res.json()) as { result?: T; error?: { message?: string } };
      if (j.result !== undefined) return j.result;
      last = new NodeSaidNo(j.error?.message ?? `Solana node ${res.status}`);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
const noAnswer = () => new BridgeError("Solana didn't answer. Try again.");

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

type LifiQuote = {
  estimate: { toAmount: string; toAmountMin: string; executionDuration: number; fromAmountUSD: string; toAmountUSD: string };
  transactionRequest?: { data?: string };
};

export async function getSolanaQuote(ask: SolanaAsk): Promise<SolanaQuote> {
  const to = ask.toToken === zeroAddress ? 18 : BASE_CHAIN.tokens.find((t) => t.address.toLowerCase() === ask.toToken.toLowerCase())?.decimals;
  if (ask.chainId !== SOLANA.id || ask.toChainId !== BASE_CHAIN.id || !to || !bridgeChain(ask.toChainId)) throw new BridgeError("That route isn't supported.");
  let q: LifiQuote;
  try {
    const params = {
      fromChain: String(SOLANA.id),
      toChain: String(BASE_CHAIN.id),
      fromToken: ask.token,
      toToken: ask.toToken,
      fromAmount: ask.amount,
      fromAddress: ask.payer,
      toAddress: ask.account,
      slippage: "0.005",
      // The one route whose transaction names the receiver, see lib/solanaTx.ts.
      allowBridges: "mayan",
    };
    // LI.FI now and then finds no route and then does a moment later.
    q = await lifi<LifiQuote>("quote", params).catch(async (e) => {
      if (!(e instanceof LifiError) || e.status !== 404) throw e;
      await new Promise((r) => setTimeout(r, 1_200));
      return lifi<LifiQuote>("quote", params);
    });
  } catch (e) {
    if (e instanceof LifiError && e.status === 429) throw new BridgeError("The bridge is busy. Try again in a few minutes.");
    if (e instanceof LifiError && e.status < 500) throw new BridgeError("No route for this amount right now. Try a bigger amount.");
    throw new BridgeError("The bridge didn't answer. Try again.");
  }
  const data = q.transactionRequest?.data;
  if (!data) throw new BridgeError("No route for this amount right now. Try a bigger amount.");
  const tx = bytes(data);
  const amount = BigInt(ask.amount);
  try {
    const read = readTx(tx);
    const names = [...new Set(read.lookups.map((l) => l.table))];
    const got = names.length ? await rpc<{ value: ({ data: [string, string] } | null)[] }>("getMultipleAccounts", [names, { encoding: "base64", commitment: "confirmed" }]).catch(() => Promise.reject(noAnswer())) : { value: [] };
    const tables = new Map(names.flatMap((n, i) => (got.value[i] ? [[n, readTable(bytes(got.value[i]!.data[0]))] as const] : [])));
    checkSolanaTx(read, tables, { payer: ask.payer, token: ask.token, amount, account: ask.account, toToken: ask.toToken, toDecimals: to, minimum: BigInt(q.estimate.toAmountMin) });
    const run = await rpc<{ value: DryRun }>("simulateTransaction", [data, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]).catch(() => Promise.reject(noAnswer()));
    if (run.value.err) {
      if (/insufficient/i.test(JSON.stringify(run.value.err))) throw new BridgeError("Not enough SOL on Solana for the network fee.");
      throw new BridgeError("This bridge wouldn't go through right now. Try again.");
    }
    checkDryRun(run.value, { payer: ask.payer, token: ask.token, amount });
  } catch (e) {
    if (e instanceof SolanaCheckError) throw new BridgeCheckError(e.message);
    throw e;
  }
  const inUsd = Number(q.estimate.fromAmountUSD);
  const outUsd = Number(q.estimate.toAmountUSD);
  if (!(outUsd >= inUsd * 0.9)) throw new BridgeError("Fees would take too much of this amount. Try a bigger one.");
  return { ...ask, toAmount: q.estimate.toAmount, toAmountMin: q.estimate.toAmountMin, inUsd, outUsd, seconds: q.estimate.executionDuration, tx };
}

export type SolanaBalance = { chainId: number; symbol: string; address: string; decimals: number; amount: string; usd: number };
/** SOL and USDC of a wallet. Throws when a balance can't be read, so it is never shown as zero. */
export async function getSolanaBalances(owner: string): Promise<{ items: SolanaBalance[]; gas: number[] }> {
  const [sol, usdc, price] = await Promise.all([
    rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
    rpc<{ value: { amount: string } }>("getTokenAccountBalance", [tokenAccount(owner, SOL_USDC), { commitment: "confirmed" }]).catch((e) => {
      // No account yet means none of it.
      if (e instanceof NodeSaidNo && /could not find account/i.test(e.message)) return { value: { amount: "0" } };
      throw e;
    }),
    lifi<{ priceUSD?: string }>("token", { chain: String(SOLANA.id), token: SOL_NATIVE }).then((t) => Number(t.priceUSD) || 0, () => 0),
  ]);
  const amounts: Record<string, string> = { SOL: String(sol.value), USDC: usdc.value.amount };
  return {
    items: SOLANA.tokens.map((t) => ({ ...t, chainId: SOLANA.id, amount: amounts[t.symbol], usd: (Number(amounts[t.symbol]) / 10 ** t.decimals) * (t.symbol === "SOL" ? price : 1) })),
    gas: BigInt(sol.value) >= KEEP_SOL / 2n ? [SOLANA.id] : [],
  };
}

type LifiStatus = { status?: string; substatus?: string; sending?: { txHash?: string }; receiving?: { amount?: string; token?: { symbol?: string; decimals?: number } } };
/** A Solana transaction that isn't in a block after this time never will be: its block number ran out. */
const LOST_MS = 4 * 60_000;

export async function getSolanaState(signature: string, sentAt: number): Promise<BridgeState> {
  const [s, chain] = await Promise.all([
    lifi<LifiStatus>("status", { txHash: signature, fromChain: String(SOLANA.id), toChain: String(BASE_CHAIN.id) }, { timeout: 10_000 }).catch(() => null),
    rpc<{ value: ({ err: unknown } | null)[] }>("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]).catch(() => null),
  ]);
  const known = s?.sending?.txHash === signature;
  if (known && s?.status === "DONE") {
    if (s.substatus === "REFUNDED") return { state: "refunded" };
    const t = s.receiving;
    return { state: "done", received: t?.amount && t.token?.decimals !== undefined ? String(Number(t.amount) / 10 ** t.token.decimals) : undefined, symbol: t?.token?.symbol };
  }
  if (known && s?.status === "FAILED") return { state: "failed" };
  const st = chain?.value[0];
  if (st?.err) return { state: "failed" };
  // Only when both answered and neither has heard of it.
  if (chain && s && !known && !st && Date.now() - sentAt > LOST_MS) return { state: "failed" };
  return { state: "waiting" };
}
