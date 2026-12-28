/**
 * Server-side keeper for WeekendStop. Lists every user with a stop, asks preview(user), and sends stop(user)
 * for anyone ready. stop() is permissionless and the contract enforces every rule (weekend window, pool-price
 * trigger, step size, slippage), so the keeper key only pays gas. Uses KEEPER_PRIVATE_KEY, like Loan Guard.
 */
import { createWalletClient, encodeFunctionData, fallback, http, type Address, type Hash } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { oneAtATime } from "@/lib/oneAtATime";
import { publicClient } from "@/lib/publicClient";
import { publicMessage } from "@/lib/safeError";
import { DATA_SUFFIX, withBuilderCode } from "@/lib/attribution";
import { MIN_STOP_POOL_USDC, WEEKEND_STOPS, poolUsdc, weekendStopAbi } from "@/lib/weekendStop";

/** stops(user): (stock, pool, feed, reserveId, tickSpacing, floor, target, slippageBps, lastStep). Only `pool` is read. */
const stopsAbi = [
  {
    type: "function",
    name: "stops",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [
      { type: "address", name: "stock" },
      { type: "address", name: "pool" },
      { type: "address", name: "feed" },
      { type: "uint32", name: "reserveId" },
      { type: "int24", name: "tickSpacing" },
      { type: "uint64", name: "floor" },
      { type: "uint64", name: "target" },
      { type: "uint16", name: "slippageBps" },
      { type: "uint64", name: "lastStep" },
    ],
  },
] as const;

export type StopEntry = { user: Address; projected: number; tx?: Hash; error?: string };
export type StopRun = { at: number; checked: number; ready: number; stopped: number; entries: StopEntry[] };

const g = globalThis as unknown as { __stopRunning?: boolean };

/** One pass over every Weekend Stop contract; returns undefined when none is set or a pass is already running. */
export async function runStopKeeper(): Promise<StopRun | undefined> {
  if (!WEEKEND_STOPS.length || g.__stopRunning) return undefined;
  g.__stopRunning = true;
  try {
    const total: StopRun = { at: Date.now(), checked: 0, ready: 0, stopped: 0, entries: [] };
    const failed: unknown[] = [];
    for (const stop of WEEKEND_STOPS) {
      // One contract's failed read must not leave the other's users unwatched.
      try {
        const run = await watch(stop);
        total.checked += run.checked;
        total.ready += run.ready;
        total.stopped += run.stopped;
        total.entries.push(...run.entries);
      } catch (e) {
        failed.push(e);
      }
    }
    if (failed.length) throw failed[0];
    return total;
  } finally {
    g.__stopRunning = false;
  }
}

async function watch(stop: Address): Promise<StopRun> {
  const n = await publicClient.readContract({ address: stop, abi: weekendStopAbi, functionName: "userCount" });
  const run: StopRun = { at: Date.now(), checked: Number(n), ready: 0, stopped: 0, entries: [] };
  if (!n) return run;
  const users = (await publicClient.multicall({
    allowFailure: false,
    contracts: Array.from({ length: Number(n) }, (_, i) => ({ address: stop, abi: weekendStopAbi, functionName: "users", args: [BigInt(i)] }) as const),
  })) as unknown as Address[];
  // preview() is false outside the weekend window, for cleared stops, and for safe positions.
  const previews = await publicClient.multicall({
    allowFailure: true,
    contracts: users.map((u) => ({ address: stop, abi: weekendStopAbi, functionName: "preview", args: [u] }) as const),
  });
  const pk = process.env.KEEPER_PRIVATE_KEY as `0x${string}` | undefined;
  const wallet = pk
    ? createWalletClient({ account: privateKeyToAccount(pk), chain: base, transport: fallback([http(process.env.BASE_RPC_URL || undefined), http("https://mainnet.base.org")]) })
    : undefined;
  for (const [i, p] of previews.entries()) {
    if (p.status !== "success") continue;
    const [ready, projected] = p.result as readonly [boolean, bigint, bigint, bigint, bigint, bigint];
    if (!ready) continue;
    run.ready++;
    const entry: StopEntry = { user: users[i], projected: Number(projected) / 1e18 };
    // Our keeper never fires into a thin pool (app rule, see MIN_STOP_POOL_USDC).
    const pool = await publicClient
      .readContract({ address: stop, abi: stopsAbi, functionName: "stops", args: [users[i]] })
      .then((x) => (x as readonly unknown[])[1] as Address)
      .catch(() => undefined);
    const depth = pool ? await poolUsdc(pool).catch(() => 0n) : 0n;
    if (depth < MIN_STOP_POOL_USDC) entry.error = "pool under $50k, skipped";
    else if (!wallet) entry.error = "keeper key not set";
    else {
      try {
        const data = encodeFunctionData({ abi: weekendStopAbi, functionName: "stop", args: [users[i]] });
        // Simulate first: a step that would revert (too soon, pool moved, guard first) costs no gas.
        await publicClient.call({ account: wallet.account, to: stop, data });
        const hash = await oneAtATime(wallet.account.address, () => wallet.sendTransaction({ to: stop, data: DATA_SUFFIX ? withBuilderCode(data) : data }));
        const r = await publicClient.waitForTransactionReceipt({ hash });
        entry.tx = hash;
        if (r.status === "success") run.stopped++;
        else entry.error = "reverted";
      } catch (e) {
        entry.error = publicMessage(e).slice(0, 160);
      }
    }
    run.entries.push(entry);
  }
  return run;
}
