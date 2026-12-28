"use client";
/**
 * The table on Markets. The rows come ready from the server; this only picks and orders them. The view is kept in the
 * address, so a refresh or a shared link opens the same one.
 */
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useWatchlist } from "@/lib/watchlist";

type Row = { symbol: string; d1?: number; row: ReactNode };
const VIEWS = [
  ["all", "All"],
  ["gainers", "Gainers"],
  ["losers", "Losers"],
  ["watchlist", "Watchlist"],
] as const;
type View = (typeof VIEWS)[number][0];
const EMPTY: Record<View, string> = {
  all: "Prices are loading. Try again in a minute.",
  gainers: "No gainers right now",
  losers: "No losers right now",
  watchlist: "Tap a star to add a stock",
};

function setParam(key: string, value?: string) {
  const u = new URL(window.location.href);
  if (value) u.searchParams.set(key, value);
  else u.searchParams.delete(key);
  window.history.replaceState(null, "", u);
}

export default function MarketTable({ head, rows }: { head: ReactNode; rows: Row[] }) {
  const params = useSearchParams();
  const watched = useWatchlist();
  const view = VIEWS.find(([v]) => v === params.get("view"))?.[0] ?? "all";
  const more = params.get("advanced") === "1";
  // The same border as the colors in the table: under 0.05% a stock is neither up nor down.
  const shown =
    view === "gainers"
      ? rows.filter((r) => (r.d1 ?? 0) >= 0.0005).sort((a, b) => b.d1! - a.d1!)
      : view === "losers"
        ? rows.filter((r) => (r.d1 ?? 0) <= -0.0005).sort((a, b) => a.d1! - b.d1!)
        : view === "watchlist"
          ? rows.filter((r) => watched.includes(r.symbol))
          : rows;
  return (
    <>
      <div className="mkt-bar">
        <div role="group" aria-label="Show" className="pilltabs">
          {VIEWS.map(([v, name]) => (
            <button key={v} type="button" aria-pressed={v === view} onClick={() => setParam("view", v === "all" ? undefined : v)}>
              {name}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm mkt-more" aria-pressed={more} onClick={() => setParam("advanced", more ? undefined : "1")}>
          Advanced
        </button>
      </div>
      <div className="mkt-wrap card">
        {shown.length ? (
          <table className={`mkt${more ? "" : " mkt-simple"}`}>
            <thead>{head}</thead>
            <tbody>{shown.map((r) => r.row)}</tbody>
          </table>
        ) : (
          <p className="px-empty">{EMPTY[view]}</p>
        )}
      </div>
    </>
  );
}
