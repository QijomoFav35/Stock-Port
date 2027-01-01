"use client";
/** "Nvidia removed from your watchlist. Undo" or "NVDA order filled. View". Goes by itself, but never while someone is on it or in another tab. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTr } from "@/components/LangProvider";
import { clearUndo, useUndo } from "@/lib/undo";

export default function UndoToast() {
  const tr = useTr();
  const u = useUndo();
  const [held, setHeld] = useState(false);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const look = () => setAway(document.hidden);
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  useEffect(() => {
    if (!u) return setHeld(false);
    if (held || away) return;
    const t = setTimeout(clearUndo, u.undo ? 6000 : 8000);
    return () => clearTimeout(t);
  }, [u, held, away]);
  return (
    <div role="status" className="undo-slot">
      {u && (
        <div key={u.id} className="undo" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
          <span>{tr(u.text)}</span>
          {u.undo ? (
            <button
              type="button"
              onClick={() => {
                u.undo();
                clearUndo();
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3 3 6l3 3M3.4 6H9.5a3.5 3.5 0 0 1 0 7H7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {tr("Undo")}
            </button>
          ) : (
            <Link href={u.href} onClick={clearUndo}>
              {tr("View")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
