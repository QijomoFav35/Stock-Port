/** Daily allowances shared by the whole site, so background work can't use up a free plan. Counted in Upstash when set. */
import { redis, storeOn } from "@/lib/usageStore";

const g = globalThis as unknown as { __caps?: Map<string, number> };
const used = (g.__caps ??= new Map());

/** Take one from today's allowance. False when it is used up. */
export async function spend(name: string, max: number): Promise<boolean> {
  const key = `stockport:cap:${name}:${new Date().toISOString().slice(0, 10)}`;
  const n = (used.get(key) ?? 0) + 1;
  if (n > max) return false;
  used.set(key, n);
  if (!storeOn()) return true;
  try {
    const all = Number(await redis(["INCR", key]));
    if (all === 1) await redis(["EXPIRE", key, "172800"]);
    return all <= max;
  } catch {
    return true; // the count in memory still holds
  }
}
