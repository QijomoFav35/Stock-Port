"use client";
import { useSyncExternalStore } from "react";
import { PAGE_COLOR, THEME_COOKIE, type Theme } from "@/lib/theme";

const CHANGED = "sp-theme";
const read = (): Theme => (document.documentElement.dataset.theme === "day" ? "day" : "night");
function subscribe(f: () => void) {
  window.addEventListener(CHANGED, f);
  return () => window.removeEventListener(CHANGED, f);
}
export const useTheme = (first: Theme = "night") => useSyncExternalStore(subscribe, read, () => first);

export function setTheme(to: Theme) {
  document.cookie = `${THEME_COOKIE}=${to}; path=/; max-age=31536000; samesite=lax`;
  const paint = () => {
    document.documentElement.dataset.theme = to;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", PAGE_COLOR[to]);
    window.dispatchEvent(new Event(CHANGED));
  };
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !document.startViewTransition) paint();
  else document.startViewTransition(paint);
}
