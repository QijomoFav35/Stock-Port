"use client";
/** Search box for /docs: hides the sections that don't mention what you typed. */
import { useEffect, useState } from "react";
import { useTr } from "@/components/LangProvider";

export default function DocsSearch() {
  const tr = useTr();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<number>();

  useEffect(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const secs = Array.from(document.querySelectorAll<HTMLElement>("section[data-doc]"));
    let n = 0;
    for (const s of secs) {
      const text = (s.textContent ?? "").toLowerCase();
      const match = words.every((w) => text.includes(w));
      s.hidden = !match;
      if (match) n += 1;
    }
    setHits(words.length ? n : undefined);
  }, [q]);

  return (
    <div style={{ marginTop: 16 }}>
      <input
        className="input"
        type="search"
        aria-label={tr("Search the docs")}
        placeholder={tr("Search docs (e.g. liquidation, fees)")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {hits !== undefined && (
        <p className="muted" role="status" style={{ fontSize: 13, margin: "8px 0 0" }}>
          {hits === 0 ? tr("Nothing matches. Try another word, or read the FAQ.") : tr(`${hits} section${hits === 1 ? "" : "s"} match.`)}
        </p>
      )}
    </div>
  );
}
