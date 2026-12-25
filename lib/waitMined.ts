import type { Hash, PublicClient, WalletClient } from "viem";
import { publicClient } from "@/lib/publicClient";

/** A sent transaction that didn't end in a receipt of its own. The message is ready to show (see shortError). */
export class TxNotDone extends Error {
  constructor(
    readonly why: "cancelled" | "replaced" | "pending",
    message: string,
  ) {
    super(message);
    this.name = "TxNotDone";
  }
}

const WAIT_MS = 5 * 60_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stillPending = () => new TxNotDone("pending", "Still pending on the network. Don't send it again. Check your wallet's activity first.");

/**
 * Asks until there is an answer or the time is up. A failed question says nothing about the transaction, so it is never
 * a reason to tell someone to try again. The card stays busy meanwhile, so nobody sends twice.
 */
async function untilKnown<T>(ask: (timeout: number) => Promise<T>, ms: number): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const left = end - Date.now();
    if (left < 1_000) throw stillPending();
    try {
      return await ask(left);
    } catch {
      await pause(Math.min(3_000, Math.max(0, end - Date.now())));
    }
  }
}

/**
 * Waits for a sent transaction. The receipt can still say "reverted": check its status. When a wallet cancels or replaces
 * a transaction, the network confirms the other one, so that is an error here and not a success.
 * After a speed-up the receipt carries the new hash: use `receipt.transactionHash` from here on.
 */
export async function waitMined(hash: Hash, { client = publicClient as PublicClient, ms = WAIT_MS }: { client?: PublicClient; ms?: number } = {}) {
  let other: "cancelled" | "replaced" | undefined;
  const receipt = await untilKnown(
    (timeout) =>
      client.waitForTransactionReceipt({
        hash,
        timeout,
        onReplaced: (r) => {
          if (r.reason !== "repriced") other = r.reason;
        },
      }),
    ms,
  );
  if (other === "cancelled") throw new TxNotDone("cancelled", "You cancelled this transaction in your wallet.");
  if (other === "replaced") throw new TxNotDone("replaced", "Another transaction from your wallet took this one's place. Check your wallet before you try again.");
  return receipt;
}

/** The same for a bundle (EIP-5792). */
export const waitBundle = (wallet: WalletClient, id: string) => untilKnown((timeout) => wallet.waitForCallsStatus({ id, timeout }), WAIT_MS);
