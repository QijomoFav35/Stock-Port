"use client";
/**
 * Links that name a spot (/protect#weekend, /stocks/nvdac?side=sell#trade) land exactly on it. The browser jumps once,
 * before slow parts of a page have loaded, and ends up in the wrong place. This waits for the target, keeps it in view
 * while the page above it settles, marks it for a moment, and stops as soon as the reader scrolls or types.
 */
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Sections that moved to another page. Old links keep working. */
const MOVED: Record<string, string> = {
  "/borrow#guard": "/protect#guard",
  "/borrow#flow": "/risks#flow",
  "/borrow#x": "/agents#x",
};
const GAP = 16;

export default function ExactSpot() {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    let stop = () => {};
    const go = () => {
      stop();
      const hash = window.location.hash;
      const id = decodeURIComponent(hash.slice(1));
      if (!id) return;
      const moved = MOVED[window.location.pathname + hash];
      if (moved) return router.replace(moved);
      const start = Date.now();
      let found = 0;
      let timer = 0;
      const end = () => {
        window.clearTimeout(timer);
        for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(e, end);
      };
      const tick = () => {
        const el = document.getElementById(id);
        if (el) {
          const bar = document.querySelector(".topbar")?.getBoundingClientRect().height ?? 0;
          const top = Math.max(0, window.scrollY + el.getBoundingClientRect().top - bar - GAP);
          const max = document.documentElement.scrollHeight - window.innerHeight;
          if (Math.abs(Math.min(top, max) - window.scrollY) > 2) window.scrollTo({ top, behavior: "instant" });
          if (!found) {
            found = Date.now();
            el.classList.add("spot");
            window.setTimeout(() => el.classList.remove("spot"), 1800);
          }
        }
        if (found ? Date.now() - found < 3500 : Date.now() - start < 8000) timer = window.setTimeout(tick, 120);
        else end();
      };
      for (const e of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(e, end, { passive: true });
      stop = end;
      timer = window.setTimeout(tick, 60);
    };
    // A client-side link changes the address without a hashchange event, so wait for the address to match the link.
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href*='#']") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      const from = Date.now();
      const wait = () => {
        if (window.location.href === a.href) go();
        else if (Date.now() - from < 8000) window.setTimeout(wait, 60);
      };
      window.setTimeout(wait, 0);
    };
    go();
    window.addEventListener("hashchange", go);
    document.addEventListener("click", click);
    return () => {
      stop();
      window.removeEventListener("hashchange", go);
      document.removeEventListener("click", click);
    };
  }, [path, router]);
  return null;
}
