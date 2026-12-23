/**
 * Small saved values that should survive a restart: Upstash when it is set, otherwise files in .data/ on your own
 * computer, with `npm run dev` and `npm start` alike. The server on Render uses Upstash only.
 * Failures are ignored: everything kept here can be worked out again.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { redis, storeOn } from "@/lib/usageStore";

const FILES = !process.env.RENDER;
const file = (key: string) => join(process.cwd(), ".data", `${key.replace(/[^\w-]+/g, "_")}.json`);

export async function recall<T>(key: string): Promise<T | undefined> {
  try {
    const raw = storeOn() ? await redis(["GET", key]) : FILES ? await readFile(file(key), "utf8") : null;
    return raw ? (JSON.parse(String(raw)) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function remember(key: string, value: unknown, seconds: number): Promise<void> {
  try {
    const raw = JSON.stringify(value);
    if (storeOn()) await redis(["SET", key, raw, "EX", String(seconds)]);
    else if (FILES) {
      await mkdir(join(process.cwd(), ".data"), { recursive: true });
      await writeFile(file(key), raw);
    }
  } catch {}
}
