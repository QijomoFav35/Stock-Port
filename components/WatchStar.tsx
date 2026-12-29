"use client";
/** The star that puts a stock on the watchlist, with a drag handle next to it while the watchlist is open on Markets. */
import { useContext } from "react";
import { companyName } from "@/lib/companies";
import { offerUndo } from "@/lib/undo";
import { WatchDragContext } from "@/lib/watchDrag";
import { restoreWatch, toggleWatch, useWatchlist } from "@/lib/watchlist";
import { useTr } from "@/components/LangProvider";

const STAR = "m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z";

export default function WatchStar({ symbol }: { symbol: string }) {
  const tr = useTr();
  const drag = useContext(WatchDragContext);
  const list = useWatchlist();
  const at = list.indexOf(symbol);
  const on = at >= 0;
  const name = companyName(symbol);
  return (
    <>
      {drag && (
        <button type="button" className="grip" aria-label={tr(`Move ${name}. Use the up and down arrow keys.`)} title={tr("Drag to reorder")} onPointerDown={(e) => drag.start(e, symbol)} onKeyDown={(e) => drag.key(e, symbol)}>
          <svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true">
            <path d="M3 2.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm-6 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm-6 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" />
          </svg>
        </button>
      )}
      <button
        type="button"
        className="star"
        aria-pressed={on}
        aria-label={tr(`${name} on your watchlist`)}
        title={on ? tr("Remove from watchlist") : tr("Add to watchlist")}
        onClick={() => {
          toggleWatch(symbol);
          if (on) offerUndo(`${name} removed from your watchlist`, () => restoreWatch(symbol, at));
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" strokeLinejoin="round" aria-hidden="true">
          <path className="star-in" d={STAR} fill="currentColor" />
          <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
    </>
  );
}
