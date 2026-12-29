"use client";
/**
 * The table on Markets. The rows come ready from the server; this only picks and orders them. The view is kept in the
 * address, so a refresh or a shared link opens the same one.
 */
import { useRouter, useSearchParams } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { useWatchlist } from "@/lib/watchlist";
import { useTr } from "@/components/LangProvider";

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

export default function MarketTable({ period, head, rows }: { /** What the percentages cover. */ period: string; head: ReactNode; rows: Row[] }) {
  const tr = useTr();
  const router = useRouter();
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
  /** The whole row opens the stock's page. Buttons keep their own job, and selecting text doesn't count as a click. */
  const open = (e: MouseEvent<HTMLElement>) => {
    const el = e.target as Element;
    if (el.closest("a, button") || window.getSelection()?.toString()) return;
    const link = el.closest("tr")?.querySelector<HTMLAnchorElement>(".mkt-sym a");
    if (!link) return;
    if (e.ctrlKey || e.metaKey) window.open(link.href, "_blank", "noopener");
    else router.push(link.pathname);
  };
  return (
    <>
      <div className="mkt-bar">
        <div role="group" aria-label={tr("Show")} className="pilltabs">
          {VIEWS.map(([v, name]) => (
            <button key={v} type="button" aria-pressed={v === view} onClick={() => setParam("view", v === "all" ? undefined : v)}>
              {tr(name)}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm mkt-more" aria-pressed={more} onClick={() => setParam("advanced", more ? undefined : "1")}>{tr("Advanced")}</button>
      </div>
      <div className="mkt-wrap card">
        {shown.length ? (
          <>
          <p className="mkt-period">{tr.rich("Price change: {0}", period.toLowerCase())}</p>
          <table className={`mkt${more ? "" : " mkt-simple"}`}>
            <thead>{tr(head)}</thead>
            <tbody onClick={open}>{shown.map((r) => r.row)}</tbody>
          </table>
          </>
        ) : (
          <p className="px-empty">{tr(EMPTY[view])}</p>
        )}
      </div>
    </>
  );
}
