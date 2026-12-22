/**
 * Saved copy of the /stats tx list, so a restart (deploy, or a free Render instance waking up) never loses it.
 * Upstash Redis over its REST API: one hash, tx hash → tx JSON. Off unless UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN are set; then every save and load is a no-op and the scan works as before.
 * Failures are logged and ignored: the onchain scan stays the source of truth.
 */
import type { Hex } from "viem";
import type { UsageTx } from "@/lib/usage";

const URL_ = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = "stockport:usage:txs";

export const storeOn = () => !!URL_ && !!TOKEN;

/** One Redis command. Throws on any failure. */
export async function redis(args: string[]): Promise<unknown> {
  const res = await fetch(URL_!, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!res.ok || j.error) throw new Error(j.error ?? `upstash ${res.status}`);
  return j.result;
}

/** Save one counted tx. Fire and forget. */
export function saveTx(tx: UsageTx) {
  if (!storeOn()) return;
  redis(["HSET", KEY, tx.hash, JSON.stringify(tx)]).catch((e) => console.warn(`[usage] save failed: ${(e as Error).message}`));
}

/** Every saved tx, or [] when the store is off or unreachable. */
export async function loadTxs(): Promise<UsageTx[]> {
  if (!storeOn()) return [];
  try {
    const flat = (await redis(["HGETALL", KEY])) as string[] | null;
    const out: UsageTx[] = [];
    for (let i = 1; i < (flat?.length ?? 0); i += 2) {
      try {
        const t = JSON.parse(flat![i]) as UsageTx;
        if (/^0x[0-9a-fA-F]{64}$/.test(t.hash) && typeof t.block === "number") out.push({ ...t, hash: t.hash as Hex });
      } catch {
        /* skip a bad row */
      }
    }
    return out;
  } catch (e) {
    console.warn(`[usage] load failed: ${(e as Error).message}`);
    return [];
  }
}
