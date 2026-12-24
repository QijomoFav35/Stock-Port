/**
 * Public usage counter: every Stock Port tx, found onchain and verified by its Builder Code.
 *
 * How it works (no database, nothing self-reported):
 * 1. Read all logs from the Aave V4 spoke and our own contracts (LoanGuard, WeekendStop, AutoPilot, SpendAgent, Crews,
 *    the crew factories) from STATS_FROM_BLOCK to the latest block, plus the Swap logs our pinned router made in each
 *    stock's USDC pool (basket buys, rotates). The app also reports txs right after they confirm, checked onchain
 *    the same way (verifyReported), so they show before the scan reaches them.
 * 2. For each tx in those logs, fetch its calldata and keep it only if it carries our Builder Code (ERC-8021).
 * 3. Classify by which contract emitted logs: LoanGuard = "guard", AutoPilot = "autopilot", SpendAgent = "spend",
 *    Crews or the crew vault factory = "crew", Aave spoke = "borrow", otherwise "trade".
 *
 * Anyone can repeat this with a block explorer, so the numbers can't be faked. State lives in server memory and is
 * rebuilt from the chain after a restart: nothing is lost on a deploy, it only takes a few minutes to catch up.
 */
import { createPublicClient, fallback, getAddress, http, pad, parseAbiItem, toEventSelector, type Address, type Hex, type Log } from "viem";
import { base } from "viem/chains";
import { AAVE_SPOKE } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { WEEKEND_STOPS } from "@/lib/weekendStop";
import { AUTOPILOT } from "@/lib/autopilotContract";
import { SPEND_AGENT } from "@/lib/spendAgent";
import { CREWS } from "@/lib/crews";
import { VAULT_FACTORY } from "@/lib/crewVault";
import { BASKET_VAULT } from "@/lib/basketVault";
import { BASKET_SELL } from "@/lib/basketSell";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { DATA_SUFFIX, hasBuilderCode } from "@/lib/attribution";
import { shortAddr as mask } from "@/lib/format";
import { AERODROME_ROUTER, allPools, findDeepestPool } from "@/lib/aerodrome";
import { KNOWN_TXS } from "@/lib/usageKnown";
import { loadTxs, saveTx } from "@/lib/usageStore";
import { blockTs } from "@/lib/blockTime";
import { USDC_BASE } from "@/lib/constants";

const SWAP_EVENT = parseAbiItem("event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)");

export type UsageKind = "trade" | "borrow" | "guard" | "autopilot" | "spend" | "crew";
export const emptyKinds = (): Record<UsageKind, number> => ({ trade: 0, borrow: 0, guard: 0, autopilot: 0, spend: 0, crew: 0 });
/** What a tx moved: USDC in dollars, or (when no USDC moved) a stock quantity. */
export type TxAmount = { usd: number } | { qty: number; symbol: string };
export type UsageTx = { hash: Hex; kind: UsageKind; wallet: Address; block: number; ts?: number; amount?: TxAmount };

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const topicAddr = (t?: Hex) => (t ? `0x${t.slice(26)}`.toLowerCase() : "");

/**
 * The amount a tx moved, from its ERC-20 Transfer logs. USDC first: what left or reached the user's wallet
 * (a basket buy's spend, a loan's borrowed USDC), else the largest single USDC transfer (a Loan Guard repay from
 * its reserve). With no USDC at all (a stock deposit), the same for tokenized stocks, as a quantity.
 */
async function txAmount(logs: Log[], wallet: Address): Promise<TxAmount | undefined> {
  const me = wallet.toLowerCase();
  const transfers = logs
    .filter((l) => l.topics[0] === TRANSFER_TOPIC && l.topics.length === 3 && l.data && l.data !== "0x")
    .map((l) => ({ token: l.address.toLowerCase(), from: topicAddr(l.topics[1]), to: topicAddr(l.topics[2]), value: BigInt(l.data) }));
  const pick = (token: string) => {
    const mine = transfers.filter((x) => x.token === token);
    if (!mine.length) return 0n;
    const out = mine.filter((x) => x.from === me).reduce((s, x) => s + x.value, 0n);
    const inn = mine.filter((x) => x.to === me).reduce((s, x) => s + x.value, 0n);
    const own = out > inn ? out : inn;
    return own > 0n ? own : mine.reduce((m, x) => (x.value > m ? x.value : m), 0n);
  };
  const usdc = pick(USDC_BASE.toLowerCase());
  if (usdc > 0n) return { usd: Number(usdc) / 1e6 };
  const stocks = await listTokenizedStocks().catch(() => []);
  let best: TxAmount | undefined;
  for (const s of stocks) {
    const v = pick(s.contract_address.toLowerCase());
    if (v === 0n) continue;
    const qty = Number(v) / 10 ** s.decimals;
    if (!best || ("qty" in best && qty > best.qty)) best = { qty, symbol: s.symbol };
  }
  return best;
}

/** ERC-4337 EntryPoints (v0.6, v0.7). Smart wallet txs are sent by a bundler, so the wallet comes from the UserOp event. */
const ENTRYPOINTS = new Set(
  ["0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789", "0x0000000071727De22E5E9d8BAf0edAc6f37da032"].map((a) => a.toLowerCase()),
);
/** keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)"), same in v0.6 and v0.7. */
const USER_OP_EVENT = "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f";

// Largest getLogs range we try: 10,000 blocks on a dedicated stats RPC (STATS_RPC_URL), 2,000 on the free public ones.
const STEP = process.env.STATS_RPC_URL ? 10_000n : 2000n;
const MIN_STEP = 10n; // some free RPC plans only allow 10 blocks per getLogs call
const BUDGET_MS = 8000; // max scan time per request, the rest continues on the next one
/** How far back from the head the live scan starts after a restart (~1 hour of Base blocks at 2s). */
const LIVE_BACK = 1800n;

/**
 * Log scans get their own pool of RPCs so /stats never stalls on one provider's rate limit (the main key has a
 * monthly cap). Order: STATS_RPC_URL (optional, server only), then free public Base RPCs that allow getLogs,
 * then the main RPC last. Reads are packed into JSON-RPC batches, so a pass is a few requests, not hundreds.
 */
const LOG_RPCS = [
  process.env.STATS_RPC_URL,
  "https://base-rpc.publicnode.com",
  "https://mainnet.base.org",
  "https://base.drpc.org",
  "https://1rpc.io/base",
  process.env.BASE_RPC_URL,
].filter((u, i, a): u is string => !!u && a.indexOf(u) === i);
export const logsClient = createPublicClient({
  chain: base,
  transport: fallback(
    // PublicNode, the one free node with wide block ranges, refuses batched requests.
    LOG_RPCS.map((u) => http(u, { batch: u.includes("publicnode.com") ? undefined : { batchSize: 20, wait: 10 }, retryCount: 1, timeout: 12_000 })),
    // An odd error from one RPC (e.g. "Transaction creation failed.") must not stop the others from being tried.
    { retryCount: 1, shouldThrow: () => false },
  ),
});

type State = {
  from: bigint;
  cursor: bigint; // next block to scan (backfill, from STATS_FROM_BLOCK up)
  /** Live cursor: scans from near the chain head forward, so new txs show within seconds even while backfill is behind. */
  tip?: bigint;
  /** Where the live scan started; backfill stops here, the live scan covers everything after it. */
  tipFrom?: bigint;
  head: bigint;
  txs: Map<Hex, UsageTx>;
  seen: Set<Hex>; // every tx hash already checked, attributed or not
  watch?: Address[];
  /** Each stock's deepest USDC pool on our router: basket buys show up there as Swap logs sent by the router. */
  pools?: Address[];
  running?: Promise<void>;
  /** Range that last worked, so we don't restart at STEP and fail again on every request. */
  step?: bigint;
  okRuns?: number;
  lastError?: string;
  ranOnce?: boolean;
  /** The one-time Blockscout restore has run (it may have fallen back to the RPC backfill). */
  restored?: boolean;
  restoring?: Promise<boolean>;
  /** Txs the restore found but couldn't read yet; retried a few at a time on each pass. */
  retry?: Map<Hex, { emitters: Set<string>; block: bigint }>;
  loaded?: boolean;
};
const g = globalThis as unknown as { __usage?: State };

/** True when a tx hash is already known as a Stock Port tx (from the last scan). */
export const isPortTx = (hash: Hex) => g.__usage?.txs.has(hash) ?? false;

export const STATS_FROM_BLOCK = process.env.STATS_FROM_BLOCK ? BigInt(process.env.STATS_FROM_BLOCK) : undefined;

async function watchList(): Promise<Address[]> {
  const all = await listTokenizedStocks();
  const stocks = all.filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol)).map((t) => getAddress(t.contract_address));
  // Without the stock list we'd skip every basket buy for good, so fail and let the next request retry.
  if (stocks.length === 0) throw new Error("tokenized stock list unavailable");
  const extra = [LOAN_GUARD, ...WEEKEND_STOPS, AUTOPILOT, SPEND_AGENT, CREWS, VAULT_FACTORY, BASKET_VAULT, BASKET_SELL].filter((a): a is Address => !!a);
  return [...stocks, AAVE_SPOKE, ...extra];
}

/**
 * What the background scan reads: the Aave spoke and our own contracts only. The stock tokens are left out because
 * every trade on Base moves them, which made the scan crawl (a few hundred blocks an hour). Basket buys and other
 * stock-only txs reach /stats through verifyReported() right after they confirm in the app.
 */
function scanList(): Address[] {
  const extra = [LOAN_GUARD, ...WEEKEND_STOPS, AUTOPILOT, SPEND_AGENT, CREWS, VAULT_FACTORY, BASKET_VAULT, BASKET_SELL].filter((a): a is Address => !!a);
  return [AAVE_SPOKE, ...extra];
}

/** Every router USDC pool per stock, plus the deepest one (basket buys can use any of them). */
async function stockPools(watch: Address[]): Promise<Address[]> {
  const skip = new Set(scanList().map((a) => a.toLowerCase()));
  const stocks = watch.filter((a) => !skip.has(a.toLowerCase()));
  const [all, deepest] = await Promise.all([
    Promise.all(stocks.map((a) => allPools(a).catch(() => [] as Address[]))),
    Promise.all(stocks.map((a) => findDeepestPool(a).catch(() => undefined))),
  ]);
  const out = new Map<string, Address>();
  for (const p of [...all.flat(), ...deepest.filter((d): d is NonNullable<typeof d> => !!d).map((d) => d.pool)]) out.set(p.toLowerCase(), p);
  return [...out.values()];
}

function carriesCode(input: Hex): boolean {
  if (hasBuilderCode(input)) return true;
  // Smart wallet batches: the suffix sits on the UserOp calldata inside handleOps, not at the very end.
  // The suffix ends with the 16-byte ERC-8021 marker, so a match means our full code plus marker is present.
  return !!DATA_SUFFIX && input.toLowerCase().includes(DATA_SUFFIX.slice(2).toLowerCase());
}

async function inspect(hash: Hex, emitters: Set<string>, block: bigint, st: State) {
  const tx = await logsClient.getTransaction({ hash });
  if (!carriesCode(tx.input)) return;
  const has = (a?: Address) => !!a && emitters.has(a.toLowerCase());
  // SpendAgent pays also touch the Aave spoke, so it is checked before "borrow".
  const kind: UsageKind = has(LOAN_GUARD) || WEEKEND_STOPS.some(has)
    ? "guard"
    : has(AUTOPILOT)
      ? "autopilot"
      : has(SPEND_AGENT)
        ? "spend"
        : has(CREWS) || has(VAULT_FACTORY)
          ? "crew"
          : emitters.has(AAVE_SPOKE.toLowerCase())
            ? "borrow"
            : "trade";
  // Loan Guard, AutoPilot and SpendAgent: every event's first indexed field is the user it acts for.
  const agentContract = kind === "guard" ? (has(LOAN_GUARD) ? LOAN_GUARD : WEEKEND_STOPS.find(has)) : kind === "autopilot" ? AUTOPILOT : kind === "spend" ? SPEND_AGENT : undefined;
  let wallet: Address = tx.from;
  const viaEntryPoint = !!tx.to && ENTRYPOINTS.has(tx.to.toLowerCase());
  const rc = await logsClient.getTransactionReceipt({ hash });
  if (viaEntryPoint || agentContract) {
    // A keeper top-up or agent rebalance is sent by the agent wallet, but it counts for the user it acted for.
    const guardLog = agentContract ? rc.logs.find((l) => l.address.toLowerCase() === agentContract.toLowerCase() && l.topics[1]) : undefined;
    const op = rc.logs.find((l) => l.topics[0] === USER_OP_EVENT && l.topics[2]);
    const topic = guardLog?.topics[1] ?? (viaEntryPoint ? op?.topics[2] : undefined);
    if (topic) wallet = getAddress(`0x${topic.slice(26)}`);
  }
  const [amount, ts] = await Promise.all([txAmount(rc.logs as Log[], wallet).catch(() => undefined), blockTs(logsClient, Number(block))]);
  const row: UsageTx = { hash, kind, wallet, block: Number(block), ts, amount };
  st.txs.set(hash, row);
  saveTx(row);
}

/**
 * After a restart, rebuild everything between STATS_FROM_BLOCK and the live scan from Blockscout's indexed log API
 * (free, no key, up to 1,000 logs a call), instead of crawling the chain 2,000 blocks at a time. Without this,
 * every deploy wiped /stats until the slow backfill caught up. Same rules as the scan decide what counts.
 * Returns true when the whole range was read; on any failure the RPC backfill takes over as before.
 */
/** With a key: Blockscout's PRO API (chain_id=8453). Without one: the Base instance, which may refuse servers (403). */
const BLOCKSCOUT = process.env.BLOCKSCOUT_API_KEY ? "https://api.blockscout.com/v2/api" : "https://base.blockscout.com/api";
async function restoreFromIndexer(st: State): Promise<boolean> {
  const end = (st.tipFrom ?? st.head) - 1n;
  if (st.cursor > end) return true;
  const queries: { address: Address; topic0?: Hex; topic1?: Hex }[] = [
    ...scanList().map((address) => ({ address })),
    ...(st.pools ?? []).map((address) => ({ address, topic0: toEventSelector(SWAP_EVENT), topic1: pad(AERODROME_ROUTER).toLowerCase() as Hex })),
  ];
  const byTx = new Map<Hex, { emitters: Set<string>; block: bigint }>();
  try {
    for (const q of queries) {
      let from = st.cursor;
      for (let page = 0; page < 50 && from <= end; page++) {
        const u = new URL(BLOCKSCOUT);
        u.search = new URLSearchParams({
          module: "logs",
          action: "getLogs",
          fromBlock: from.toString(),
          toBlock: end.toString(),
          address: q.address,
          ...(q.topic0 && q.topic1 ? { topic0: q.topic0, topic1: q.topic1, topic0_1_opr: "and" } : {}),
          ...(process.env.BLOCKSCOUT_API_KEY ? { chain_id: "8453", apikey: process.env.BLOCKSCOUT_API_KEY } : {}),
        }).toString();
        // Blockscout's keyless limit is 5 requests a second; a refused or failed call is retried up to 4 times.
        let res: Response | undefined;
        for (let attempt = 0; attempt < 5; attempt++) {
          await new Promise((r) => setTimeout(r, attempt ? 1_500 * attempt : 250));
          res = await fetch(u, {
            headers: { accept: "application/json", "user-agent": "StockPort/1.0 (+https://www.stockport.pro/stats)" },
            signal: AbortSignal.timeout(20_000),
          }).catch(() => undefined);
          if (res?.ok) break;
        }
        if (!res?.ok) throw new Error(`blockscout ${res?.status ?? "unreachable"}${process.env.BLOCKSCOUT_API_KEY ? "" : " (no BLOCKSCOUT_API_KEY set)"}`);
        const j = (await res.json()) as { status?: string; message?: string; result?: { transactionHash: Hex; blockNumber: string; address: string }[] | string };
        const rows = Array.isArray(j.result) ? j.result : [];
        if (j.status !== "1" && rows.length === 0) {
          if (/no (records|logs)/i.test(j.message ?? "") || j.message === "OK") break;
          throw new Error(`blockscout: ${j.message ?? "error"}`);
        }
        let last = from;
        for (const r of rows) {
          const block = BigInt(r.blockNumber);
          if (block > last) last = block;
          if (st.seen.has(r.transactionHash)) continue;
          const e = byTx.get(r.transactionHash) ?? { emitters: new Set<string>(), block };
          e.emitters.add(r.address.toLowerCase());
          byTx.set(r.transactionHash, e);
        }
        if (rows.length < 1000) break;
        from = last === from ? from + 1n : last; // full page: continue from the last block (dupes are skipped)
      }
    }
    // Check each tx. Free RPCs refuse some reads under load, so failed ones are retried (with a pause) up to
    // 4 rounds; any still unread go to st.retry and are tried again on later passes. Nothing stops the restore.
    let todo = [...byTx.entries()];
    for (let round = 0; round < 4 && todo.length; round++) {
      if (round) await new Promise((r) => setTimeout(r, 2_000 * round));
      const failed: typeof todo = [];
      for (let k = 0; k < todo.length; k += 10) {
        const batch = todo.slice(k, k + 10);
        const res = await Promise.allSettled(batch.map(([h, e]) => inspect(h, e.emitters, e.block, st)));
        res.forEach((r, n) => (r.status === "fulfilled" ? st.seen.add(batch[n][0]) : failed.push(batch[n])));
      }
      todo = failed;
    }
    st.retry = new Map([...(st.retry ?? []), ...todo]);
    st.cursor = end + 1n;
    console.log(`[usage] restored from Blockscout up to block ${end}: ${st.txs.size} txs counted, ${byTx.size} checked, ${todo.length} to retry`);
    return true;
  } catch (e) {
    console.warn(`[usage] Blockscout restore failed, using the RPC backfill: ${(e as Error).message}`);
    return false;
  }
}

/**
 * One scan pass. Never throws: on any RPC trouble it keeps what it has, notes the error, and the next request
 * continues from the same block. A range is only marked done once every tx in it was checked.
 */
let lastWarn: number | undefined;
async function scan(st: State) {
  const started = Date.now();
  // Once per process: put back every tx saved before the restart (no-op when the store isn't set up).
  if (!st.loaded) {
    st.loaded = true;
    for (const t of await loadTxs()) {
      if (!st.txs.has(t.hash)) st.txs.set(t.hash, t);
      st.seen.add(t.hash);
    }
  }
  let step = "stock list";
  try {
    st.watch ??= await watchList();
    step = "stock pools";
    st.pools ??= await stockPools(st.watch);
    step = "block number";
    st.head = await logsClient.getBlockNumber();
  } catch (e) {
    st.lastError = (e as Error).message?.slice(0, 160) ?? "rpc error";
    // Log at most once a minute. Strip URLs so an RPC key never reaches the logs.
    if (Date.now() - (lastWarn ?? 0) > 60_000) {
      lastWarn = Date.now();
      console.warn(`[usage] scan stuck at ${step}: ${st.lastError.replace(/https?:\/\/\S+/g, "<url>")}`);
    }
    return;
  }
  // A restart (every deploy) resets the backfill to STATS_FROM_BLOCK. Start a live cursor about an hour back
  // from the head, so the feed shows new txs at once; backfill then fills the gap up to where the live scan began.
  if (st.tip === undefined) {
    st.tipFrom = st.head > LIVE_BACK ? st.head - LIVE_BACK : 0n;
    if (st.tipFrom < st.cursor) st.tipFrom = st.cursor;
    st.tip = st.tipFrom;
  }
  // Once per process: rebuild the history from the indexer, so a deploy doesn't wipe /stats.
  if (st.retry?.size && !st.restoring) {
    for (const [h, e] of [...st.retry.entries()].slice(0, 20)) {
      const ok = await inspect(h, e.emitters, e.block, st).then(
        () => true,
        () => false,
      );
      if (ok) {
        st.seen.add(h);
        st.retry.delete(h);
      }
    }
  }
  // It runs in the background: the live scan carries on, and the RPC backfill waits until it's done.
  if (!st.restored) {
    st.restored = true;
    st.restoring = restoreFromIndexer(st).finally(() => {
      st.restoring = undefined;
    });
  }
  if (!(await scanSpan(st, "tip", st.head, started))) return;
  const backfillEnd = (st.tipFrom ?? st.head + 1n) - 1n;
  if (!st.restoring && st.cursor <= backfillEnd) await scanSpan(st, "cursor", backfillEnd, started);
}

/** Scan blocks [st[which], end] within the time budget. Returns false on an RPC failure (retry next pass). */
async function scanSpan(st: State, which: "tip" | "cursor", end: bigint, started: number): Promise<boolean> {
  const at = () => st[which] as bigint;
  let step = st.step ?? STEP;
  while (at() <= end && Date.now() - started < BUDGET_MS) {
    const to = at() + step - 1n > end ? end : at() + step - 1n;
    let logs: Log[];
    try {
      // Some free RPCs (PublicNode) refuse more than 10 addresses per getLogs, so the lists go in groups of 8.
      const groups = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / 8) }, (_, i) => a.slice(i * 8, i * 8 + 8));
      const parts = await Promise.all([
        ...groups(scanList()).map((g) => logsClient.getLogs({ address: g, fromBlock: at(), toBlock: to }) as Promise<Log[]>),
        ...groups(st.pools ?? []).map(
          (g) =>
            logsClient.getLogs({ address: g, event: SWAP_EVENT, args: { sender: AERODROME_ROUTER }, fromBlock: at(), toBlock: to }).then(
              (l) => l as unknown as Log[],
            ),
        ),
      ]);
      logs = parts.flat();
    } catch (e) {
      st.lastError = (e as Error).message?.slice(0, 160) ?? "rpc error";
      if (step > MIN_STEP) {
        step = step / 2n < MIN_STEP ? MIN_STEP : step / 2n; // provider refused the range, retry smaller
        st.step = step;
        st.okRuns = 0;
        continue;
      }
      return false; // rate limited even at the smallest range: try again on the next request
    }
    // Widen again after a run of successes, in case the refusal was a short rate limit.
    st.okRuns = (st.okRuns ?? 0) + 1;
    if (st.okRuns >= 5 && step < STEP) {
      step = step * 2n > STEP ? STEP : step * 2n;
      st.step = step;
      st.okRuns = 0;
    }
    const byTx = new Map<Hex, { emitters: Set<string>; block: bigint }>();
    for (const l of logs) {
      if (!l.transactionHash || st.seen.has(l.transactionHash)) continue;
      const e = byTx.get(l.transactionHash) ?? { emitters: new Set<string>(), block: l.blockNumber ?? to };
      e.emitters.add(l.address.toLowerCase());
      byTx.set(l.transactionHash, e);
    }
    // Check each tx once; a failed read is retried on the next pass, already-checked ones are skipped.
    const items = [...byTx.entries()];
    let failed = false;
    for (let i = 0; i < items.length; i += 20) {
      if (Date.now() - started >= BUDGET_MS) {
        failed = true;
        break;
      }
      const batch = items.slice(i, i + 20);
      const res = await Promise.allSettled(batch.map(([h, e]) => inspect(h, e.emitters, e.block, st)));
      res.forEach((r, j) => {
        if (r.status === "fulfilled") st.seen.add(batch[j][0]);
        else {
          failed = true;
          st.lastError = String((r.reason as Error)?.message ?? r.reason).slice(0, 160);
        }
      });
    }
    if (failed) {
      // Busy range or rate limit: try a smaller range next time so it can finish.
      if (step > MIN_STEP) st.step = step / 2n < MIN_STEP ? MIN_STEP : step / 2n;
      return false;
    }
    st[which] = to + 1n;
    st.lastError = undefined;
  }
  return true;
}

/**
 * Count txs the app reports right after they confirm, so they show on /stats without waiting for the log scan.
 * Same rules as the scan: the tx must have succeeded, carry our Builder Code and emit a log from a watched
 * contract (stock, Aave spoke, Stock Port contract). Returns how many were newly counted.
 */
export async function verifyReported(hashes: Hex[]): Promise<number> {
  const st = usageState();
  if (!st) return 0;
  st.watch ??= await watchList();
  const watched = new Set(st.watch.map((a) => a.toLowerCase()));
  let added = 0;
  for (const hash of hashes) {
    if (st.txs.has(hash)) continue;
    const rc = await logsClient.getTransactionReceipt({ hash }).catch(() => undefined);
    if (!rc || rc.status !== "success") continue;
    const emitters = new Set(rc.logs.map((l) => l.address.toLowerCase()).filter((a) => watched.has(a)));
    if (!emitters.size) continue;
    await inspect(hash, emitters, rc.blockNumber, st);
    st.seen.add(hash);
    if (st.txs.has(hash)) added++;
  }
  return added;
}

/** How long ago a tx happened, from its block's real timestamp (the same time Basescan shows). */
const age = (t: UsageTx) => (t.ts ? Math.max(0, Date.now() - t.ts * 1000) : 0);

export type UsageSummary = {
  configured: boolean;
  fromBlock?: number;
  scannedTo?: number;
  behind?: number;
  /** Older blocks still to backfill after a restart; the live feed does not wait for them. */
  backfillBehind?: number;
  txs?: number;
  wallets?: number;
  byKind?: Record<UsageKind, number>;
  recent?: { hash: Hex; kind: UsageKind; wallet: string; block: number; ago: number; amount?: TxAmount }[];
  /** True while the last pass stopped on an RPC error (rate limit). Counts so far are still real. */
  stalled?: boolean;
  /** Stock Port txs and wallets in the last 24 hours (43,200 Base blocks). */
  last24h?: { txs: number; wallets: number; byKind: Record<UsageKind, number> };
};

function usageState(): State | undefined {
  if (STATS_FROM_BLOCK === undefined || !DATA_SUFFIX) return undefined;
  return (g.__usage ??= { from: STATS_FROM_BLOCK, cursor: STATS_FROM_BLOCK, head: STATS_FROM_BLOCK, txs: new Map<Hex, UsageTx>(), seen: new Set<Hex>() });
}

/**
 * Background catch-up, started once at server boot (instrumentation.ts). Before this, the scan only moved when
 * someone opened /stats, 8 seconds at a time, so after a restart it could sit far behind the chain head for hours.
 * Now passes run back to back until the head is reached, then every 20 seconds to pick up new blocks.
 */
export function startUsageLoop() {
  const gl = globalThis as unknown as { __usageLoop?: boolean };
  if (gl.__usageLoop || !usageState()) return;
  gl.__usageLoop = true;
  let known = false;
  const tick = async () => {
    const st = usageState()!;
    // Count the txs we already know about first, so /stats never shows 0 while the scan catches up after a deploy.
    // Each one is checked onchain with the same rules as an app report; the scan still finds every other tx.
    if (!known) {
      await verifyReported(KNOWN_TXS).catch(() => 0);
      known = KNOWN_TXS.every((h) => st.seen.has(h)); // any read that failed is retried on the next pass
    }
    // A tx whose block time couldn't be read (RPC hiccup) gets it on a later pass, so it never sits at "0s ago".
    for (const t of [...st.txs.values()].filter((x) => !x.ts).slice(0, 20)) t.ts = await blockTs(logsClient, t.block);
    try {
      st.running ??= scan(st).finally(() => {
        st.running = undefined;
        st.ranOnce = true;
      });
      await st.running;
    } catch {
      /* scan never throws; keep looping */
    }
    const behind = st.head - (st.cursor - 1n);
    // Behind: next pass right away (a short pause after an RPC error). Caught up: check new blocks every 20 s.
    const wait = behind > 50n ? (st.lastError ? 3_000 : 200) : 20_000;
    setTimeout(() => void tick(), wait).unref?.();
  };
  setTimeout(() => void tick(), 5_000).unref?.();
}

export async function getUsage(): Promise<UsageSummary> {
  const st = usageState();
  if (!st) return { configured: false };
  // One scan at a time. Only the very first request waits for it; later ones answer at once from what is
  // already counted while the next pass runs in the background, so /stats never hangs on "Reading Base".
  const first = st.cursor === st.from && st.txs.size === 0 && !st.ranOnce;
  st.running ??= scan(st).finally(() => {
    st.running = undefined;
    st.ranOnce = true;
  });
  if (first) await st.running;

  const list = [...st.txs.values()].sort((a, b) => b.block - a.block);
  const byKind = emptyKinds();
  for (const t of list) byKind[t.kind]++;
  // Live: the head-side scan. Backfill (older blocks after a restart) is reported separately.
  const scannedTo = (st.tip ?? st.cursor) - 1n;
  return {
    configured: true,
    fromBlock: Number(st.from),
    scannedTo: Number(scannedTo),
    behind: Number(st.head - scannedTo),
    backfillBehind: st.tipFrom !== undefined && st.cursor < st.tipFrom ? Number(st.tipFrom - st.cursor) : 0,
    txs: list.length,
    wallets: new Set(list.map((t) => t.wallet.toLowerCase())).size,
    byKind,
    stalled: !!st.lastError,
    last24h: (() => {
      const since = Date.now() / 1000 - 86_400;
      const day = list.filter((t) => (t.ts ?? 0) > since);
      const k = emptyKinds();
      for (const t of day) k[t.kind]++;
      return { txs: day.length, wallets: new Set(day.map((t) => t.wallet.toLowerCase())).size, byKind: k };
    })(),
    recent: list.slice(0, 12).map((t) => ({ hash: t.hash, kind: t.kind, wallet: mask(t.wallet), block: t.block, ago: age(t), amount: t.amount })),
  };
}

export type WalletActivity = {
  configured: boolean;
  txs: { hash: Hex; kind: UsageKind; block: number; ago: number }[];
  byKind: Record<UsageKind, number>;
  /** Blocks still to read before the list is complete. */
  behind: number;
};

/** One wallet's own Stock Port txs, from the same Builder Code scan as the public stats. */
export async function getWalletActivity(wallet: Address): Promise<WalletActivity> {
  const byKind = emptyKinds();
  const u = await getUsage();
  const st = g.__usage;
  if (!u.configured || !st) return { configured: false, txs: [], byKind, behind: 0 };
  const me = wallet.toLowerCase();
  const mine = [...st.txs.values()].filter((t) => t.wallet.toLowerCase() === me).sort((a, b) => b.block - a.block);
  for (const t of mine) byKind[t.kind]++;
  return {
    configured: true,
    txs: mine.slice(0, 100).map((t) => ({ hash: t.hash, kind: t.kind, block: t.block, ago: age(t) })),
    byKind,
    behind: Number(st.head - (st.cursor - 1n)),
  };
}
