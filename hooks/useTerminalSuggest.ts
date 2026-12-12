"use client";
/**
 * Suggestions for the terminal tray: asks /api/terminal/suggest 240 ms after the last keystroke and cancels the
 * previous request, so typing never waits on the network. Until the first answer (or when it fails) a short
 * built-in list shows, filtered by what is typed.
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";

const FALLBACK = ["Buy $20 of Big 7", "Show my portfolio", "Top movers today", "Sell 50% of my Big 7", "How do I borrow without selling?", "Swap 5 USDC to ETH for gas"];

const filter = (q: string) => {
  const t = q.trim().toLowerCase();
  return t ? FALLBACK.filter((s) => t.split(/\s+/).every((w) => s.toLowerCase().includes(w))) : FALLBACK;
};

export function useTerminalSuggest(q: string, active: boolean) {
  const path = usePathname();
  const { address } = useAccount();
  const [list, setList] = useState<string[]>(() => filter(""));
  const ctrl = useRef<AbortController>(undefined);

  useEffect(() => {
    if (!active) return;
    setList((prev) => (prev.length ? prev : filter(q)));
    const timer = setTimeout(() => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      fetch("/api/terminal/suggest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q, path, wallet: address }),
        signal: c.signal,
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((j: { suggestions?: string[] }) => setList(j.suggestions?.length ? j.suggestions : filter(q)))
        .catch((e) => {
          if ((e as Error)?.name !== "AbortError") setList(filter(q));
        });
    }, 240);
    return () => clearTimeout(timer);
  }, [q, active, path, address]);

  useEffect(() => () => ctrl.current?.abort(), []);
  return list;
}
