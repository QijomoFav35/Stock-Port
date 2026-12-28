"use client";
/** The watchlist: stocks someone starred, kept in this browser only. No wallet and no account needed. */
import { useSyncExternalStore } from "react";
import { UNIVERSE } from "@/lib/baskets";

const KEY = "sp-watchlist";
const NONE: readonly string[] = [];
const listeners = new Set<() => void>();
let list: readonly string[] | undefined;

function read(): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? UNIVERSE.filter((s) => saved.includes(s)) : NONE;
  } catch {
    return NONE;
  }
}
const get = () => (list ??= read());
const tell = () => listeners.forEach((l) => l());
/** Another tab changed it. */
const other = (e: StorageEvent) => {
  if (e.key !== KEY && e.key !== null) return;
  list = undefined;
  tell();
};
function subscribe(l: () => void) {
  if (!listeners.size) window.addEventListener("storage", other);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (!listeners.size) window.removeEventListener("storage", other);
  };
}

export function toggleWatch(symbol: string) {
  // Read again first: another tab may have added one.
  const now = read();
  list = now.includes(symbol) ? now.filter((s) => s !== symbol) : [...now, symbol];
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  tell();
}

export const useWatchlist = () => useSyncExternalStore(subscribe, get, () => NONE);
