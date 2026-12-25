"use client";
/**
 * Main tabs open at once because their pages are fetched ahead, once the current page has settled. "light" covers the
 * pages without wallet code. "all" adds the others, about 1 MB of code, once a pointer or the keyboard reaches a menu bar
 * on a good connection. Data saver turns it off.
 */
import { useEffect, useState } from "react";

export type Ready = "none" | "light" | "all";
export function useReadyTabs(): Ready {
  const [ready, setReady] = useState<Ready>("none");
  useEffect(() => {
    const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (net?.saveData || /2g/.test(net?.effectiveType ?? "")) return;
    const a = setTimeout(() => setReady("light"), 1200);
    const events = net?.effectiveType === "3g" ? [] : ["pointerover", "focusin"];
    const stop = () => events.forEach((e) => document.removeEventListener(e, near));
    function near(e: Event) {
      if (!(e.target as Element | null)?.closest?.(".topbar, .mnav")) return;
      clearTimeout(a);
      stop();
      setReady("all");
    }
    events.forEach((e) => document.addEventListener(e, near, { passive: true }));
    return () => {
      clearTimeout(a);
      stop();
    };
  }, []);
  return ready;
}
const LIGHT = new Set(["/", "/markets", "/insights"]);
/** The Link `prefetch` value: true fetches the whole page, null leaves it to Next. */
export const ahead = (ready: Ready, href: string) => (ready === "all" || (ready === "light" && LIGHT.has(href)) ? true : null);
