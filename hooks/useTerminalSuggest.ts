"use client";
/**
 * Suggestions for the terminal tray: asks /api/terminal/suggest 240 ms after the last keystroke and cancels the
 * previous request, so typing never waits on the network. Until the first answer (or when it fails) a short
 * built-in list shows, filtered by what is typed.
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const FALLBACK = ["Get started with $5 of Big 7", "Buy $10 of Big 7", "Buy $5 of IPO Szn", "Buy $10 of AI Bubble", "Buy $10 of Port Elon", "What is a tokenized stock?"];

const filter = (q: string) => {
  const t = q.trim().toLowerCase();
  return t ? FALLBACK.filter((s) => t.split(/\s+/).every((w) => s.toLowerCase().includes(w))) : FALLBACK;
};

export function useTerminalSuggest(q: string, active: boolean) {
  const path = usePathname();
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
        body: JSON.stringify({ q, path }),
        signal: c.signal,
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((j: { suggestions?: string[] }) => setList(j.suggestions?.length ? j.suggestions : filter(q)))
        .catch((e) => {
          if ((e as Error)?.name !== "AbortError") setList(filter(q));
        });
    }, 240);
    return () => clearTimeout(timer);
  }, [q, active, path]);

  useEffect(() => () => ctrl.current?.abort(), []);
  return list;
}
