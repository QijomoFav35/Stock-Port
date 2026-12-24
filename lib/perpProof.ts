/**
 * Server only. A shared trade is looked up from its transaction on Base, never from numbers in the link, so nobody can make
 * a Stock Port card for a trade that didn't happen.
 */
import { getAddress, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { TRADE_ID, perpTrades, type PerpTrade } from "@/lib/perpTrades";

const kept = ((globalThis as unknown as { __perpProof?: Map<string, { at: number; trade?: PerpTrade }> }).__perpProof ??= new Map());
/** Veranta's contract that fills orders. Its event names the trader in the second word. */
const FILLS = "0x0c16ff40065cc3ab4bc55b60e447504afb9c7970";
const PAGES = 6;

export async function sharedTrade(id: string): Promise<PerpTrade | undefined> {
  const m = TRADE_ID.exec(id);
  if (!m) return undefined;
  const key = id.toLowerCase();
  const hit = kept.get(key);
  if (hit && (hit.trade || Date.now() - hit.at < 20_000)) return hit.trade;
  const trade = await find(m[1] as Hex, key).catch(() => undefined);
  if (kept.size > 2_000) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: Date.now(), trade });
  return trade;
}

async function find(hash: Hex, id: string) {
  const r = await publicClient.getTransactionReceipt({ hash });
  if (r.status !== "success") return undefined;
  const traders = new Set(
    r.logs
      .filter((l) => l.address.toLowerCase() === FILLS)
      .flatMap((l) => [0, 1, 2].map((i) => l.data.slice(2 + i * 64, 2 + (i + 1) * 64)))
      .filter((w) => /^0{24}[0-9a-f]{40}$/i.test(w) && !/^0{40}/.test(w))
      .map((w) => getAddress(`0x${w.slice(24)}`)),
  );
  for (const who of [...traders].slice(0, 4)) {
    for (let p = 1; p <= PAGES; p++) {
      const { trades, pages } = await perpTrades(who, p, 100);
      const found = trades.find((t) => t.id.toLowerCase() === id);
      if (found) return found;
      if (p >= pages) break;
    }
  }
  return undefined;
}
