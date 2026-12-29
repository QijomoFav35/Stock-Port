"use client";
/** The live price in a stock page's header. The number counts to its new value in place, with no color flash. */
import { useEffect, useState } from "react";
import { SESSION_LABEL, sessionAt, type Session } from "@/lib/marketSession";
import type { Quote } from "@/lib/thesisTypes";
import Count from "@/components/Count";
import { useTr } from "@/components/LangProvider";

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function StockPrice({
  symbol,
  quote,
  onchain,
}: {
  symbol: string;
  quote?: Quote;
  /** The price in the stock's pool on Base. */ onchain?: number;
}) {
  const tr = useTr();
  const [q, setQ] = useState(quote);
  // Known in the browser only: the page itself can be a few minutes old.
  const [session, setSession] = useState<Session>();
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      setSession(sessionAt(Date.now()));
      if (document.hidden) return;
      try {
        const j = (await (await fetch(`/api/thesis?symbol=${symbol}`)).json()) as { quote?: Quote };
        if (!dead && j.quote) setQ(j.quote);
      } catch {}
    };
    void pull();
    const timer = setInterval(pull, 20_000);
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [symbol]);
  if (!q) return null;
  const flat = q.d1 === undefined || Math.abs(q.d1) < 0.0005;
  return (
    <div className="stk-price">
      <span className="num stk-now"><Count text={usd(q.price)} /></span>
      {q.d1 !== undefined && (
        <span className={`num thesis-move ${flat ? "" : q.d1 < 0 ? "down" : "up"}`}>
          {flat ? tr("Unchanged") : tr(`${q.d1 < 0 ? "−" : "+"}${(Math.abs(q.d1) * 100).toFixed(1)}%`)} {tr(q.when)}
        </span>
      )}
      {onchain ? <span className="muted num">{tr.rich("Onchain {0}", usd(onchain))}</span> : null}
      {session && <span className="muted">{tr(SESSION_LABEL[session])}</span>}
    </div>
  );
}
