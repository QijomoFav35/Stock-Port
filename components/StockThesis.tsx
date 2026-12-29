"use client";
/**
 * The bull and bear case. The page sends the first one, this keeps it current.
 */
import { useEffect, useState } from "react";
import type { Quote, ThesisView } from "@/lib/thesisTypes";
import { useTr } from "@/components/LangProvider";

/** Both points together must stay under the 280 characters of a post. */
const brief = (s: string) => (s.length <= 95 ? s : `${s.slice(0, s.lastIndexOf(" ", 94)).replace(/[,.;:]$/, "")}…`);
export default function StockThesis({ symbol, ticker, thesis }: { symbol: string; ticker: string; thesis?: ThesisView }) {
  const tr = useTr();
  const [t, setT] = useState(thesis);
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        const j = (await (await fetch(`/api/thesis?symbol=${symbol}`)).json()) as { quote?: Quote; thesis?: ThesisView };
        if (dead) return;
        if (!j.quote) return;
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
  if (!t) return null;

  const link = `https://www.stockport.pro/stocks/${symbol.toLowerCase()}#thesis`;
  const post = `https://x.com/intent/post?text=${encodeURIComponent(`$${ticker}: bull vs bear\n\nBull: ${brief(t.bull[0])}\n\nBear: ${brief(t.bear[0])}\n\nWhich side are you on?`)}&url=${encodeURIComponent(link)}`;
  return (
    <section id="thesis" className="card pad thesis" aria-label={tr(`${ticker} bull and bear case`)}>
      <>
          <div className="thesis-sides">
            <Side title="Bull case" tone="bull" points={t.bull} />
            <Side title="Bear case" tone="bear" points={t.bear} />
          </div>
          {t.watch && (
            <p className="thesis-watch">
              <b>{tr("What to watch:")}</b> {tr(t.watch)}
            </p>
          )}
          <div className="thesis-foot">
              <a className="btn btn-ghost" href={`/stocks/${symbol.toLowerCase()}/image`} download={`${ticker}-bull-vs-bear.png`}>{tr("Save")}</a>
              <a className="btn btn-ghost" href={post} target="_blank" rel="noreferrer">{tr("Share")}</a>
          </div>
      </>
    </section>
  );
}

function Side({ title, tone, points }: { title: string; tone: "bull" | "bear"; points: string[] }) {
  const tr = useTr();
  return (
    <div className={`thesis-side ${tone}`}>
      <h2>{tr(title)}</h2>
      <ul>
        {points.map((p) => (
          <li key={p}>{tr(p)}</li>
        ))}
      </ul>
    </div>
  );
}
