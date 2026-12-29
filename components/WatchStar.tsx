"use client";
/** The star that puts a stock on the watchlist. */
import { companyName } from "@/lib/companies";
import { toggleWatch, useWatchlist } from "@/lib/watchlist";
import { useTr } from "@/components/LangProvider";

export default function WatchStar({ symbol }: { symbol: string }) {
  const tr = useTr();
  const on = useWatchlist().includes(symbol);
  return (
    <button type="button" className="star" aria-pressed={on} aria-label={tr(`${companyName(symbol)} on your watchlist`)} title={on ? tr("Remove from watchlist") : tr("Add to watchlist")} onClick={() => toggleWatch(symbol)}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
