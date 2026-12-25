"use client";
/**
 * The live price with the bull and bear case under it. The page sends the first values, this keeps them current: the
 * number simply changes in place, with no color flash and no movement.
 */
import { useEffect, useState } from "react";
import type { Quote, ThesisView } from "@/lib/thesisTypes";

/** Both points together must stay under the 280 characters of a post. */
const brief = (s: string) => (s.length <= 95 ? s : `${s.slice(0, s.lastIndexOf(" ", 94)).replace(/[,.;:]$/, "")}…`);
const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export default function StockThesis({ symbol, ticker, quote, thesis }: { symbol: string; ticker: string; quote?: Quote; thesis?: ThesisView }) {
  const [q, setQ] = useState(quote);
  const [t, setT] = useState(thesis);
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        const j = (await (await fetch(`/api/thesis?symbol=${symbol}`)).json()) as { quote?: Quote; thesis?: ThesisView };
        if (dead) return;
        if (!j.quote) return;
        setQ(j.quote);
        setT(j.thesis); // none: a point went out of date and a new case is being written
      } catch {}
    };
    void pull();
    const timer = setInterval(pull, 20_000);
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [symbol]);
  if (!q && !t) return null;

  const link = `https://www.stockport.pro/stocks/${symbol.toLowerCase()}#thesis`;
  const post = t && `https://x.com/intent/post?text=${encodeURIComponent(`$${ticker}: bull vs bear\n\nBull: ${brief(t.bull[0])}\n\nBear: ${brief(t.bear[0])}\n\nWhich side are you on?`)}&url=${encodeURIComponent(link)}`;
  return (
    <section id="thesis" className="card pad thesis" aria-label={`${ticker} bull and bear case`}>
      <div className="thesis-top">
        <strong>{ticker}</strong>
        {q && <span className="num thesis-price">{usd(q.price)}</span>}
        {q?.d1 !== undefined && (
          <span className={`num thesis-move ${Math.abs(q.d1) < 0.0005 ? "" : q.d1 < 0 ? "down" : "up"}`}>
            {Math.abs(q.d1) < 0.0005 ? "Unchanged" : `${q.d1 < 0 ? "Down" : "Up"} ${(Math.abs(q.d1) * 100).toFixed(1)}%`} {q.when}
          </span>
        )}
      </div>
      {t && (
        <>
          <div className="thesis-sides">
            <Side title="Bull case" tone="bull" points={t.bull} />
            <Side title="Bear case" tone="bear" points={t.bear} />
          </div>
          {t.watch && (
            <p className="thesis-watch">
              <b>What to watch:</b> {t.watch}
            </p>
          )}
          <div className="thesis-foot">
              <a className="btn btn-ghost" href={`/stocks/${symbol.toLowerCase()}/image`} download={`${ticker}-bull-vs-bear.png`}>
                Save
              </a>
              <a className="btn btn-ghost" href={post} target="_blank" rel="noreferrer">
                Share
              </a>
          </div>
        </>
      )}
    </section>
  );
}

function Side({ title, tone, points }: { title: string; tone: "bull" | "bear"; points: string[] }) {
  return (
    <div className={`thesis-side ${tone}`}>
      <h2>{title}</h2>
      <ul>
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}
