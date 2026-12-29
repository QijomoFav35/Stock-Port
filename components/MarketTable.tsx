"use client";
/**
 * The table on Markets. The rows come ready from the server; this only picks and orders them. The view is kept in the
 * address, so a refresh or a shared link opens the same one.
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Glide from "@/components/Glide";
import { rowTops, settleRows } from "@/lib/motion";
import { WatchDragContext } from "@/lib/watchDrag";
import { beforeWatchChange, setWatchlist, watchlistNow, useWatchlist } from "@/lib/watchlist";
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
          ? watched.flatMap((s) => rows.find((r) => r.symbol === s) ?? [])
          : rows;
  // When the order changes, rows travel to their new place instead of jumping.
  const body = useRef<HTMLTableSectionElement>(null);
  const tops = useRef<ReturnType<typeof rowTops>>(undefined);
  const snap = () => {
    tops.current = body.current ? rowTops(body.current) : undefined;
  };
  useEffect(() => beforeWatchChange(snap), []);
  const order = shown.map((r) => r.symbol).join();
  useLayoutEffect(() => {
    if (body.current && tops.current) settleRows(body.current, tops.current);
    tops.current = undefined;
  }, [order]);
  const drag = useMemo(() => {
    const symbols = () => order.split(",");
    const move = (from: number, to: number) => {
      const next = symbols();
      next.splice(to, 0, ...next.splice(from, 1));
      setWatchlist([...next, ...watchlistNow().filter((s) => !next.includes(s))]);
    };
    return {
      key: (e: KeyboardEvent<HTMLButtonElement>, symbol: string) => {
        const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        if (!by) return;
        e.preventDefault();
        const from = symbols().indexOf(symbol);
        const grip = e.currentTarget;
        if (from + by < 0 || from + by >= symbols().length) return;
        move(from, from + by);
        // React may take the row out and put it back, which drops the focus.
        requestAnimationFrame(() => grip.focus());
      },
      start: (e: PointerEvent<HTMLButtonElement>, symbol: string) => {
        if (e.button || !body.current) return;
        e.preventDefault();
        e.currentTarget.focus();
        const trs = [...body.current.children] as HTMLElement[];
        const boxes = trs.map((r) => r.getBoundingClientRect());
        const from = symbols().indexOf(symbol);
        const row = trs[from];
        const pointer = e.pointerId;
        const y0 = e.clientY + window.scrollY;
        let to = from;
        row.classList.add("dragged");
        const onMove = (ev: globalThis.PointerEvent) => {
          if (ev.pointerId !== pointer) return;
          const low = boxes[0].top - boxes[from].top;
          const high = boxes[boxes.length - 1].bottom - boxes[from].bottom;
          const by = Math.max(low, Math.min(high, ev.clientY + window.scrollY - y0));
          const mid = boxes[from].top + boxes[from].height / 2 + by;
          to = boxes.filter((b, i) => i !== from && b.top + b.height / 2 < mid).length;
          row.style.transform = `translateY(${by}px)`;
          trs.forEach((r, i) => {
            if (i === from) return;
            const shift = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0;
            r.style.transform = shift ? `translateY(${shift * boxes[from].height}px)` : "";
          });
        };
        const end = (keep: boolean) => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", drop);
          window.removeEventListener("pointercancel", stop);
          window.removeEventListener("keydown", esc);
          const was = body.current ? rowTops(body.current) : undefined;
          for (const r of trs) r.style.transform = "";
          row.classList.remove("dragged");
          if (keep && to !== from) {
            move(from, to);
            tops.current = was;
          } else if (was && body.current) settleRows(body.current, was);
        };
        const drop = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && end(true);
        const stop = (ev: globalThis.PointerEvent) => ev.pointerId === pointer && end(false);
        const esc = (ev: globalThis.KeyboardEvent) => ev.key === "Escape" && end(false);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", drop);
        window.addEventListener("pointercancel", stop);
        window.addEventListener("keydown", esc);
      },
    };
  }, [order]);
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
          <Glide id="markets" slide={false} />
          {VIEWS.map(([v, name]) => (
            <button key={v} type="button" aria-pressed={v === view} onClick={() => {
                snap();
                setParam("view", v === "all" ? undefined : v);
              }}>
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
            <tbody ref={body} onClick={open}>
              <WatchDragContext.Provider value={view === "watchlist" && shown.length > 1 ? drag : undefined}>{shown.map((r) => r.row)}</WatchDragContext.Provider>
            </tbody>
          </table>
          </>
        ) : (
          <p className="px-empty">{tr(EMPTY[view])}</p>
        )}
      </div>
    </>
  );
}
