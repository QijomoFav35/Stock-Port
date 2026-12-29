"use client";
/** "Nvidia removed from your watchlist. Undo". Goes after six seconds, but never while someone is on it. */
import { useEffect, useState } from "react";
import { useTr } from "@/components/LangProvider";
import { clearUndo, useUndo } from "@/lib/undo";

export default function UndoToast() {
  const tr = useTr();
  const u = useUndo();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!u) return setHeld(false);
    if (held) return;
    const t = setTimeout(clearUndo, 6000);
    return () => clearTimeout(t);
  }, [u, held]);
  return (
    <div role="status" className="undo-slot">
      {u && (
        <div key={u.id} className="undo" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
          <span>{tr(u.text)}</span>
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
        </div>
      )}
    </div>
  );
}
