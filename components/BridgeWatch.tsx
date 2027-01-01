"use client";
/**
 * Says when a bridge arrives while someone is on another page. The Swap page watches its own (hooks/useBridge.ts,
 * hooks/useSolanaBridge.ts) and keeps it in this browser. The entry stays, marked as told, so Swap can still show the receipt.
 */
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { sayDone } from "@/lib/undo";

type Entry = { tx: string; chainId: number; toChainId: number; at: number; told?: boolean };
const KEEP_MS = 24 * 3600_000;
const SOL = "sp_bridge_sol:";

function read(key: string): Entry | undefined {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "null") as Entry | null;
    return p && typeof p.tx === "string" && !p.told && Date.now() - p.at < KEEP_MS ? p : undefined;
  } catch {
    return undefined;
  }
}
function keys(): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith("sp_bridge:") || k.startsWith(SOL));
  } catch {
    return [];
  }
}

async function ask(key: string, p: Entry) {
  const { bridgeChain } = await import("@/lib/bridge");
  const s = key.startsWith(SOL)
    ? await (await import("@/lib/solana")).getSolanaState(p.tx, p.at)
    : await (await import("@/lib/bridgeClient")).askState(p.tx as `0x${string}`, p.chainId, p.toChainId);
  return { state: s.state, to: bridgeChain(p.toChainId)?.name ?? "Base" };
}

export default function BridgeWatch() {
  const onSwap = usePathname() === "/swap";
  useEffect(() => {
    if (onSwap) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      let young = false;
      let open = false;
      for (const key of keys()) {
        const p = read(key);
        if (!p) continue;
        const s = await ask(key, p).catch(() => undefined);
        if (!live) return;
        if (!s || s.state === "waiting") {
          open = true;
          young ||= Date.now() - p.at < 3 * 60_000;
          continue;
        }
        // Another tab may have told it, or Swap may have cleared it, while we asked.
        if (read(key)?.tx !== p.tx) continue;
        try {
          localStorage.setItem(key, JSON.stringify({ ...p, told: true }));
        } catch {}
        sayDone(s.state === "done" ? `Your bridge landed on ${s.to}` : s.state === "refunded" ? "Your bridge was refunded" : "Your bridge didn't go through", "/swap");
      }
      if (open) timer = setTimeout(look, young ? 5_000 : 20_000);
    };
    // A moment after the page, so it never competes with it.
    timer = setTimeout(look, 1_500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [onSwap]);
  return null;
}
