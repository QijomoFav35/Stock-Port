/**
 * Live agent: an autonomous agent wallet on Base with stock-backed credit. On each run it:
 *  1. asks Stock Port's paid /api/brief and gets HTTP 402 with a price, payee and one-time memo,
 *  2. pays it with SpendAgent.spend(owner, payee, amount, memo): USDC borrowed against the owner's stocks on Aave,
 *     inside the limits the owner set onchain (per payment, per day, health floor),
 *  3. retries with the tx hash, reads the brief, and decides what it means for the owner's loan,
 *  4. leaves a public receipt (GET /api/agent/live): Spent events of this agent, read from the chain.
 *
 * Server env: LIVE_AGENT_KEY (the agent wallet, needs a little ETH for gas), LIVE_AGENT_OWNER (the wallet whose
 * stocks back it; it must have set this agent and the paywall payee in SpendAgent), NEXT_PUBLIC_SITE_URL.
 */
import { blocksFor } from "@/lib/blockTime";
import { createWalletClient, decodeEventLog, encodeFunctionData, fallback, getAddress, http, isAddress, parseAbiItem, type Address, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { SPEND_AGENT, SPEND_AGENT_FROM_BLOCK, bytes32ToMemo, memoToBytes32, spendAgentAbi } from "@/lib/spendAgent";
import { withBuilderCode } from "@/lib/attribution";

const key = (process.env.LIVE_AGENT_KEY || "") as Hex;
const rawOwner = process.env.LIVE_AGENT_OWNER || "";
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";
export const LIVE_AGENT_ON = /^0x[0-9a-fA-F]{64}$/.test(key) && isAddress(rawOwner) && !!SPEND_AGENT;
export const LIVE_AGENT: Address | undefined = LIVE_AGENT_ON ? privateKeyToAccount(key).address : undefined;
const OWNER: Address | undefined = isAddress(rawOwner) ? getAddress(rawOwner) : undefined;
/** Never pay more than this per brief, whatever the 402 asks (USDC, 6 decimals). */
const MAX_PRICE = 1_000_000n;

type Run = { at: string; tx?: Hash; paid?: string; headline?: string; decision?: string; error?: string };
const g = globalThis as unknown as { __liveAgentRuns?: Run[] };
const runs = (g.__liveAgentRuns ??= []);

/** What the brief means for a stock-backed loan, in one line. */
function decide(b: { navFrozen?: boolean; stocks?: { symbol: string; gapPct: number }[] }): string {
  const worst = (b.stocks ?? []).reduce<{ symbol: string; gapPct: number } | undefined>((m, s) => (!m || s.gapPct < m.gapPct ? s : m), undefined);
  if (!worst) return "No pool data: hold.";
  if (b.navFrozen && worst.gapPct <= -3) return `${worst.symbol} trades ${Math.abs(worst.gapPct)}% under its frozen NAV: Loan Guard should repay early before the open.`;
  if (worst.gapPct <= -1.5) return `${worst.symbol} is ${Math.abs(worst.gapPct)}% under NAV: watch the loan, no action yet.`;
  return "Pools track NAV: loans are fine, hold.";
}

export async function runLiveAgent(): Promise<Run> {
  const run: Run = { at: new Date().toISOString() };
  try {
    if (!LIVE_AGENT_ON || !OWNER || !SPEND_AGENT) throw new Error("live agent not configured");
    const url = new URL("/api/brief", SITE).toString();
    const first = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (first.status !== 402) throw new Error(`expected 402, got ${first.status}`);
    const req = (await first.json()) as { spendAgent?: { payTo: Address; amount: string; memo: string } };
    const sa = req.spendAgent;
    if (!sa?.payTo || !sa.memo) throw new Error("402 offered no Spend Agent payment");
    const amount = BigInt(sa.amount);
    if (amount > MAX_PRICE) throw new Error(`price ${amount} over the agent's own cap`);

    const account = privateKeyToAccount(key);
    const wallet = createWalletClient({ account, chain: base, transport: fallback([http(process.env.BASE_RPC_URL || undefined), http("https://mainnet.base.org")]) });
    const data = encodeFunctionData({ abi: spendAgentAbi, functionName: "spend", args: [OWNER, getAddress(sa.payTo), amount, memoToBytes32(sa.memo)] });
    const tx = await wallet.sendTransaction({ to: SPEND_AGENT, data: withBuilderCode(data) });
    run.tx = tx;
    const rc = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 45_000 });
    if (rc.status !== "success") throw new Error("spend reverted");
    run.paid = (Number(amount) / 1e6).toFixed(2);

    // The receipt can take a moment to be visible to the paywall's RPC.
    let body: { headline?: string; navFrozen?: boolean; stocks?: { symbol: string; gapPct: number }[] } | undefined;
    for (let i = 0; i < 4 && !body; i++) {
      const r = await fetch(url, { headers: { "x-payment": tx }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (r.ok) body = await r.json();
      else await new Promise((res) => setTimeout(res, 2500));
    }
    if (!body) throw new Error("paid, but the brief didn't unlock");
    run.headline = body.headline;
    run.decision = decide(body);
  } catch (e) {
    run.error = (e as Error).message?.slice(0, 160);
  }
  runs.unshift(run);
  runs.splice(20);
  return run;
}

const spentEvent = parseAbiItem(
  "event Spent(address indexed user, address indexed agent, address indexed payee, uint256 amount, uint256 healthBefore, uint256 healthAfter, bytes32 memo)",
);

const readSpent = (fromBlock: bigint, toBlock: bigint) =>
  publicClient.getLogs({ address: SPEND_AGENT!, event: spentEvent, args: { agent: LIVE_AGENT! }, fromBlock, toBlock });

/** Public receipts: this run log (since the last restart) plus the agent's Spent events onchain (last ~7 days). */
export async function liveAgentLog() {
  if (!LIVE_AGENT_ON || !LIVE_AGENT || !SPEND_AGENT) return { on: false as const };
  const head = await publicClient.getBlockNumber();
  // 7 days of blocks at Base's measured block rate (it went from 2s to 0.2s blocks, so a fixed count drifted).
  const week = await blocksFor(publicClient, 7 * 86_400);
  const back = head > week ? head - week : 0n;
  const start = back > SPEND_AGENT_FROM_BLOCK ? back : SPEND_AGENT_FROM_BLOCK;
  // Read in 500k-block ranges so the RPC never refuses one call for being too wide.
  const logs: Awaited<ReturnType<typeof readSpent>> = [];
  for (let f = start; f <= head; f += 500_000n) {
    const t = f + 499_999n > head ? head : f + 499_999n;
    logs.push(...(await readSpent(f, t).catch(() => [])));
  }
  const onchain = logs
    .map((l) => {
      const ev = decodeEventLog({ abi: [spentEvent], data: l.data, topics: l.topics });
      return { tx: l.transactionHash, block: Number(l.blockNumber), usdc: Number(ev.args.amount) / 1e6, healthAfter: Number(ev.args.healthAfter) / 1e18, memo: bytes32ToMemo(ev.args.memo) };
    })
    .reverse()
    .slice(0, 20);
  return { on: true as const, agent: LIVE_AGENT, owner: OWNER, runs, onchain };
}
