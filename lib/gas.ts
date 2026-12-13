"use client";
/**
 * Gas limit for wallets that confirm one tx at a time (MetaMask, Rabby…).
 *
 * Their own estimate leaves almost no margin, and swap gas can move ~25% in seconds, so a swap that
 * estimated fine can revert out of gas. Before each step we:
 *  1. wait until the node has the block of the previous step (an approval), so the estimate sees it,
 *  2. estimate this exact call and give it gas = estimate × 1.5 + 30,000, capped at 8,000,000 but never below
 *     estimate × 1.2 (a 9-stock rotate needs ~3.2M; the old 3M cap made it run out of gas),
 *  3. check the wallet holds enough ETH to pay for that limit, and say so plainly if not.
 * Smart accounts (contract wallets) and failed estimates keep the wallet's own gas: we add nothing.
 */
import type { Address, Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { withBuilderCode } from "@/lib/attribution";

export const GAS_CAP = 8_000_000n;

/** estimate × 1.5 + 30k, capped, and never less than estimate × 1.2 so a big basket can't run out of gas. */
export function bufferedGas(estimate: bigint): bigint {
  const g = (estimate * 3n) / 2n + 30_000n;
  const floor = (estimate * 6n) / 5n;
  const capped = g > GAS_CAP ? GAS_CAP : g;
  return capped < floor ? floor : capped;
}

export class NotEnoughGasError extends Error {}

async function waitForBlock(block: bigint, timeoutMs = 12_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if ((await publicClient.getBlockNumber({ cacheTime: 0 })) >= block) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

const smart = new Map<string, boolean>();

/**
 * Spread into sendTransaction: `{ gas }` when we could measure the call, `{}` otherwise.
 * Throws NotEnoughGasError when the wallet clearly can't pay for the tx.
 */
export async function gasFor(
  account: Address,
  call: { to: Address; data: Hex; value?: Hex | string },
  afterBlock?: bigint,
): Promise<{ gas?: bigint }> {
  const key = account.toLowerCase();
  if (!smart.has(key)) {
    const code = await publicClient.getCode({ address: account }).catch(() => undefined);
    smart.set(key, Boolean(code && code !== "0x"));
  }
  if (smart.get(key)) return {};
  if (afterBlock !== undefined) await waitForBlock(afterBlock).catch(() => undefined);

  const value = BigInt(call.value ?? "0x0");
  let estimate: bigint;
  try {
    estimate = await publicClient.estimateGas({ account, to: call.to, data: withBuilderCode(call.data), value });
  } catch {
    return {}; // Let the wallet estimate; the plan was already simulated before the first prompt.
  }
  const gas = bufferedGas(estimate);
  try {
    const [balance, fees] = await Promise.all([publicClient.getBalance({ address: account }), publicClient.estimateFeesPerGas()]);
    // The wallet needs the full limit × max fee up front, even though Base usually charges far less.
    if (balance < gas * fees.maxFeePerGas + value) {
      throw new NotEnoughGasError("Not enough ETH on Base to pay gas for this step. Add a little ETH to your wallet and try again.");
    }
  } catch (e) {
    if (e instanceof NotEnoughGasError) throw e;
  }
  return { gas };
}
