"use client";
/**
 * Instant feedback on every page change: a blue bar runs across the top the moment you tap a link, and if
 * the page takes more than a blink, the Stock Port fin pulses in the middle of the screen until it arrives.
 */
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/Navbar";

export default function NavProgress() {
  const path = usePathname();
  const [state, setState] = useState<"idle" | "bar" | "logo">("idle");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  // The new page arrived: finish.
  useEffect(() => {
    clear();
    setState("idle");
  }, [path]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Same page (only the hash or query changes): nothing to load.
      if (url.pathname === window.location.pathname) return;
      clear();
      setState("bar");
      timers.current.push(setTimeout(() => setState("logo"), 350));
      // Never spin forever if the navigation was cancelled.
      timers.current.push(setTimeout(() => setState("idle"), 12_000));
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clear();
    };
  }, []);

  if (state === "idle") return null;
  return (
    <>
      <div className="navbar-progress" aria-hidden="true" />
      {state === "logo" && (
        <div className="page-loader" role="status" aria-label="Loading">
          <span className="page-loader-mark">
            <LogoMark size={56} />
          </span>
        </div>
      )}
    </>
  );
}
