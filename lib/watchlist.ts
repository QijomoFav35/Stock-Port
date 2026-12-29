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
    return Array.isArray(saved) ? [...new Set(saved as string[])].filter((s) => (UNIVERSE as readonly string[]).includes(s)) : NONE;
  } catch {
    return NONE;
  }
}
const before = new Set<() => void>();
/** Runs right before the list changes, while the old one is still on screen. */
export const beforeWatchChange = (f: () => void) => {
  before.add(f);
  return () => void before.delete(f);
};
const get = () => (list ??= read());
const tell = () => listeners.forEach((l) => l());
/** Another tab changed it. */
const other = (e: StorageEvent) => {
  if (e.key !== KEY && e.key !== null) return;
  before.forEach((f) => f());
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
  setWatchlist(now.includes(symbol) ? now.filter((s) => s !== symbol) : [...now, symbol]);
}

/** Puts a stock back where it was. */
export function restoreWatch(symbol: string, at: number) {
  const now = read().filter((s) => s !== symbol);
  setWatchlist([...now.slice(0, at), symbol, ...now.slice(at)]);
}

export const watchlistNow = () => read();

/** The list in the owner's own order. */
export function setWatchlist(next: readonly string[]) {
  before.forEach((f) => f());
  list = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
  tell();
}

export const useWatchlist = () => useSyncExternalStore(subscribe, get, () => NONE);
