"use client";
/** The magnifier in the top bar. The search itself is fetched when it is first needed. "/" opens it too (Ctrl K is the terminal's). */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useTr } from "@/components/LangProvider";

const load = () => import("@/components/SearchSheet");
const SearchSheet = dynamic(load, { ssr: false });

export default function Search() {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
      // Never on top of another window, such as a trade review.
      if (e.key !== "/" || typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <button type="button" className="find-btn" aria-label={tr("Search stocks and baskets")} aria-haspopup="dialog" onPointerEnter={() => void load().catch(() => {})} onClick={() => setOpen(true)}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {open && <SearchSheet onClose={() => setOpen(false)} />}
    </>
  );
}
