"use client";
/** Search for stocks and baskets. Empty, it shows the watchlist first. Enter opens the first result, up and down walk through the list. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AssetLogo, AssetSheet, AssetStack } from "@/components/AssetPanel";
import Move from "@/components/Move";
import WatchStar from "@/components/WatchStar";
import { companyName, ticker } from "@/lib/companies";
import { find } from "@/lib/find";
import { usd } from "@/lib/format";
import { useWatchlist } from "@/lib/watchlist";
import { useTr } from "@/components/LangProvider";

type Quote = { symbol: string; price?: number; d1?: number };
const stockHref = (s: string) => `/stocks/${s.toLowerCase()}`;
const basketHref = (id: string) => `/baskets?basket=${id}`;

export default function SearchSheet({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const watched = useWatchlist();
  // Starring a stock in the open list must not move it from under the finger.
  const [first] = useState(watched);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const f = requestAnimationFrame(() => input.current?.focus());
    let live = true;
    fetch("/api/find")
      .then((r) => (r.ok ? r.json() : undefined))
      .then((d: { list?: Quote[] } | undefined) => live && d?.list && setQuotes(Object.fromEntries(d.list.map((q) => [q.symbol, q]))))
      .catch(() => {});
    return () => {
      live = false;
      cancelAnimationFrame(f);
    };
  }, []);

  /** The focus itself moves, so Enter, Ctrl + Enter and screen readers treat a result as the link it is. */
  const walk = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const at = e.target as HTMLElement;
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by) {
      const links = [...e.currentTarget.querySelectorAll<HTMLElement>("a.ax-item")];
      const from = links.findIndex((l) => l === at || l.parentElement === at.closest(".find-row"));
      e.preventDefault();
      if (from + by < 0) input.current?.focus();
      else links[from + by]?.focus();
    } else if (at !== input.current && e.key.length === 1 && e.key !== " ") input.current?.focus(); // typing goes on in the box
  };

  const { stocks, baskets } = find(typed);
  const mine = typed.trim() ? [] : stocks.filter((s) => first.includes(s));
  const rest = stocks.filter((s) => !mine.includes(s));
  const stock = (s: string) => (
    <div key={s} className="find-row">
      <Link href={stockHref(s)} prefetch={false} className="ax-item" onClick={onClose}>
        <AssetLogo symbol={s} size={36} />
        <span className="ax-name">
          <b>{tr(companyName(s))}</b>
          <small>{tr(ticker(s))}</small>
        </span>
        {quotes[s]?.price !== undefined && (
          <span className="ax-name ax-end num">
            <b>{usd(quotes[s].price)}</b>
            <small>
              <Move d1={quotes[s].d1} />
            </small>
          </span>
        )}
      </Link>
      <WatchStar symbol={s} />
    </div>
  );
  const group = (title: string, items: ReactNode[]) =>
    items.length > 0 && (
      <div role="group" aria-label={tr(title)}>
        <div className="menu-title">{tr(title)}</div>
        {items}
      </div>
    );

  return createPortal(
    <AssetSheet title="Search" onClose={onClose}>
      <div style={{ display: "contents" }} onKeyDown={walk}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const to = !typed.trim() ? undefined : stocks[0] ? stockHref(stocks[0]) : baskets[0] ? basketHref(baskets[0].id) : undefined;
          if (!to) return;
          onClose();
          router.push(to);
        }}
      >
        <input ref={input} className="px-find" type="search" placeholder={tr("Stock or basket")} aria-label={tr("Search stocks and baskets")} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" maxLength={40} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </form>
      <div className="ax-list find-list">
        {group("Watchlist", mine.map(stock))}
        {group("Stocks", rest.map(stock))}
        {group(
          "Baskets",
          baskets.map((b) => (
            <Link key={b.id} href={basketHref(b.id)} prefetch={false} className="ax-item" onClick={onClose}>
              <AssetStack symbols={b.legs.map((l) => l.symbol)} size={36} />
              <span className="ax-name">
                <b>{tr(b.name)}</b>
                <small>{tr.rich("{0} stocks", b.legs.length)}</small>
              </span>
            </Link>
          )),
        )}
        {!stocks.length && !baskets.length && <p className="px-empty">{tr("Nothing found")}</p>}
      </div>
      </div>
    </AssetSheet>,
    document.body,
  );
}
