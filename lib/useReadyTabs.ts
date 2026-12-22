"use client";
/**
 * Main tabs open at once because their pages are fetched ahead, once the current page has settled. "light" covers the
 * pages without wallet code, "all" adds the others on a good connection. Data saver turns it off.
 */
import { useEffect, useState } from "react";

export type Ready = "none" | "light" | "all";
export function useReadyTabs(): Ready {
  const [ready, setReady] = useState<Ready>("none");
  useEffect(() => {
    const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (net?.saveData || /2g/.test(net?.effectiveType ?? "")) return;
    const a = setTimeout(() => setReady("light"), 1200);
    const b = net?.effectiveType === "3g" ? undefined : setTimeout(() => setReady("all"), 3500);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  return ready;
}
const LIGHT = new Set(["/", "/markets", "/insights"]);
/** The Link `prefetch` value: true fetches the whole page, null leaves it to Next. */
export const ahead = (ready: Ready, href: string) => (ready === "all" || (ready === "light" && LIGHT.has(href)) ? true : null);
