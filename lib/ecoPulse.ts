/**
 * Ecosystem pulse: what happened onchain around tokenized stocks on Base in the last 24 hours.
 * Read straight from Base logs, no database, nothing self-reported:
 * - Every Transfer of the tokenized stocks we list (how many moves, how many wallets, about how many dollars,
 *   and which stock moved the most). Dollar value uses each token's Chainlink NAV reference price.
 * - Every tx that touched the Aave V4 spoke where tokenized stocks are lent and borrowed (supply, borrow, repay,
 *   withdraw, liquidation), and the wallets involved.
 * The scan keeps a rolling 24 hour window in server memory and only reads new blocks on each pass.
 */
import { getAddress, parseAbiItem, type Address, type Hex } from "viem";
import { logsClient } from "@/lib/usage";
import { AAVE_SPOKE } from "@/lib/aave";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";
import { blocksFor } from "@/lib/blockTime";

const STEP = 10_000n; // Base makes 5 blocks a second now, so ranges are wider than before
const MIN_STEP = 10n;
const BUDGET_MS = 7000;
const PARALLEL = 2; // block ranges read at the same time; halves the first 24 hour fill without tripping RPC rate limits
const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const ZERO = "0x0000000000000000000000000000000000000000";

type Move = { block: number; token: Address; from: Address; to: Address; value: bigint; tx: Hex };
type AaveTx = { block: number; tx: Hex; users: Address[] };
type State = {
  start: bigint; // first block of the window we began with
  window: bigint; // blocks in 24 hours at the measured block rate
  cursor: bigint;
  head: bigint;
  moves: Move[];
  aave: Map<Hex, AaveTx>;
  step: bigint;
  tokens?: { address: Address; symbol: string; decimals: number; nav?: number }[];
  running?: Promise<void>;
  lastError?: string;
};
const g = globalThis as unknown as { __eco?: State };

async function scan(st: State) {
  const started = Date.now();
  try {
    if (!st.tokens) {
      const all = await listTokenizedStocks();
      st.tokens = all
        .filter((t) => (UNIVERSE as readonly string[]).includes(t.symbol))
        .map((t) => ({ address: getAddress(t.contract_address), symbol: t.symbol, decimals: t.decimals, nav: t.nav_price }));
    }
    st.head = await logsClient.getBlockNumber();
    st.window = await blocksFor(logsClient, 86_400); // re-measured at most hourly
  } catch (e) {
    st.lastError = (e as Error).message?.slice(0, 160) ?? "rpc error";
    return;
  }
  const addrs = st.tokens.map((t) => t.address);
  const read = async (from: bigint, to: bigint) => {
    const [transfers, spoke] = await Promise.all([
      logsClient.getLogs({ address: addrs, event: TRANSFER, fromBlock: from, toBlock: to }),
      logsClient.getLogs({ address: AAVE_SPOKE, fromBlock: from, toBlock: to }),
    ]);
    return { to, transfers, spoke };
  };
  while (st.cursor <= st.head && Date.now() - started < BUDGET_MS) {
    // Split what is left into up to PARALLEL ranges and read them together.
    const ranges: [bigint, bigint][] = [];
    for (let f = st.cursor; f <= st.head && ranges.length < PARALLEL; f += st.step) {
      ranges.push([f, f + st.step - 1n > st.head ? st.head : f + st.step - 1n]);
    }
    const results = await Promise.allSettled(ranges.map(([f, t]) => read(f, t)));
    // Keep results in block order and stop at the first failed range, so nothing is skipped or counted twice.
    let failed: unknown;
    let bad = false;
    for (const res of results) {
      if (res.status === "rejected") {
        failed = res.reason;
        bad = true;
        break;
      }
      const { to, transfers, spoke } = res.value;
      for (const l of transfers) {
        if (!l.args.from || !l.args.to || l.args.value === undefined || !l.transactionHash) continue;
        st.moves.push({ block: Number(l.blockNumber), token: getAddress(l.address), from: l.args.from, to: l.args.to, value: l.args.value, tx: l.transactionHash });
      }
      for (const l of spoke) {
        if (!l.transactionHash) continue;
        const row = st.aave.get(l.transactionHash) ?? { block: Number(l.blockNumber), tx: l.transactionHash, users: [] };
        for (const t of l.topics.slice(1)) {
          if (t && /^0x0{24}[0-9a-fA-F]{40}$/.test(t) && !/^0x0{64}$/.test(t)) row.users.push(getAddress(`0x${t.slice(26)}`));
        }
        st.aave.set(l.transactionHash, row);
      }
      st.cursor = to + 1n;
      st.lastError = undefined;
    }
    if (bad) {
      st.lastError = (failed as Error)?.message?.slice(0, 160) ?? "rpc error";
      if (st.step <= MIN_STEP) break;
      st.step = st.step / 2n < MIN_STEP ? MIN_STEP : st.step / 2n;
    }
  }
  // Drop anything older than 24 hours.
  const floor = Number(st.head - st.window);
  st.moves = st.moves.filter((m) => m.block > floor);
  for (const [k, v] of st.aave) if (v.block <= floor) st.aave.delete(k);
}

export type EcoPulse = {
  /** True once the whole 24 hour window has been read. Until then the numbers are partial and not shown. */
  ready: boolean;
  hoursCovered: number;
  transfers: number;
  wallets: number;
  usd: number;
  top?: { symbol: string; usd: number; transfers: number };
  aaveTxs: number;
  aaveWallets: number;
  asOf: number;
  stalled: boolean;
};

export async function getEcoPulse(): Promise<EcoPulse> {
  let st = g.__eco;
  if (!st) {
    const head = await logsClient.getBlockNumber();
    const window = await blocksFor(logsClient, 86_400);
    const start = head - window;
    st = g.__eco = { start, window, cursor: start, head, moves: [], aave: new Map(), step: STEP };
  }
  st.running ??= scan(st).finally(() => (st!.running = undefined));
  await st.running;

  const byToken = new Map((st.tokens ?? []).map((t) => [t.address.toLowerCase(), t]));
  const wallets = new Set<string>();
  const perStock = new Map<string, { usd: number; transfers: number }>();
  let usd = 0;
  for (const m of st.moves) {
    const t = byToken.get(m.token.toLowerCase());
    if (!t) continue;
    if (m.from !== ZERO) wallets.add(m.from.toLowerCase());
    if (m.to !== ZERO) wallets.add(m.to.toLowerCase());
    const v = (Number(m.value) / 10 ** t.decimals) * (t.nav ?? 0);
    usd += v;
    const row = perStock.get(t.symbol) ?? { usd: 0, transfers: 0 };
    row.usd += v;
    row.transfers += 1;
    perStock.set(t.symbol, row);
  }
  const topRow = [...perStock.entries()].sort((a, b) => b[1].usd - a[1].usd)[0];
  const aaveWallets = new Set<string>();
  for (const a of st.aave.values()) for (const u of a.users) aaveWallets.add(u.toLowerCase());
  const scanned = st.cursor - 1n;
  const windowStart = st.head - st.window > st.start ? st.head - st.window : st.start;
  const covered = (Number(scanned - windowStart) / Number(st.window)) * 86_400;
  return {
    ready: st.cursor > st.head - st.window / 288n, // within about 5 minutes of the chain head, whole window read
    hoursCovered: Math.max(0, Math.min(24, covered / 3600)),
    transfers: st.moves.length,
    wallets: wallets.size,
    usd,
    top: topRow ? { symbol: topRow[0].replace(/c$/, ""), ...topRow[1] } : undefined,
    aaveTxs: st.aave.size,
    aaveWallets: aaveWallets.size,
    asOf: Date.now(),
    stalled: !!st.lastError,
  };
}
