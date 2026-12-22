"use client";
/**
 * The live price with the bull and bear case under it. The page sends the first values, this keeps them current: the
 * number simply changes in place, with no color flash and no movement.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Quote, ThesisView } from "@/lib/thesisTypes";

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ago = (ms: number) => {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  const [n, w] = m < 60 ? [m, "minute"] : m < 2880 ? [Math.round(m / 60), "hour"] : [Math.round(m / 1440), "day"];
  return `${n} ${w}${n === 1 ? "" : "s"} ago`;
};

export default function StockThesis({ symbol, ticker, quote, thesis }: { symbol: string; ticker: string; quote?: Quote; thesis?: ThesisView }) {
  const [q, setQ] = useState(quote);
  const [t, setT] = useState(thesis);
  const [when, setWhen] = useState("");
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        const j = (await (await fetch(`/api/thesis?symbol=${symbol}`)).json()) as { quote?: Quote; thesis?: ThesisView };
        if (dead) return;
        if (j.quote) setQ(j.quote);
        if (j.thesis) setT(j.thesis);
      } catch {}
    };
    void pull();
    const timer = setInterval(pull, 20_000);
    return () => {
      dead = true;
      clearInterval(timer);
    };
  }, [symbol]);
  // Worked out in the browser, so the server's clock and the visitor's never disagree.
  const at = t?.at;
  useEffect(() => {
    if (!at) return;
    const set = () => setWhen(ago(at));
    set();
    const timer = setInterval(set, 60_000);
    return () => clearInterval(timer);
  }, [at]);
  if (!q && !t) return null;

  const link = `https://www.stockport.pro/stocks/${symbol.toLowerCase()}#thesis`;
  const post = t && `https://x.com/intent/post?text=${encodeURIComponent(`$${ticker}: bull vs bear\n\nBull: ${t.bull[0]}\n\nBear: ${t.bear[0]}\n\nWhich side are you on?`)}&url=${encodeURIComponent(link)}`;
  return (
    <section id="thesis" className="card pad thesis" aria-label={`${ticker} bull and bear case`}>
      <div className="thesis-top">
        <strong>{ticker}</strong>
        {q && <span className="num thesis-price">{usd(q.price)}</span>}
        {q?.d1 !== undefined && (
          <span className={`num thesis-move ${q.d1 < 0 ? "down" : "up"}`}>
            {q.d1 < 0 ? "Down" : "Up"} {(Math.abs(q.d1) * 100).toFixed(1)}% {q.when}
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
            <span className="muted">
              {when && `Written ${when}. `}
              <Link href="/docs#insights">How it&apos;s made</Link>
            </span>
            <span style={{ display: "flex", gap: 8 }}>
              <a className="btn btn-ghost" href={`/stocks/${symbol.toLowerCase()}/image`} download={`${ticker}-bull-vs-bear.png`}>
                Save
              </a>
              <a className="btn btn-ghost" href={post} target="_blank" rel="noreferrer">
                Share
              </a>
            </span>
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
