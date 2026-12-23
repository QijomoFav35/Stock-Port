"use client";
/** The pages behind today's market insights, listed in the docs instead of on the cards. */
import { useEffect, useState } from "react";
import type { ReadCard } from "@/lib/readCards";

type Cases = { symbol: string; name: string; sources: { label: string; url?: string }[] };

function Links({ of }: { of: { label: string; url?: string }[] }) {
  return of.map((s, i) => (
    <span key={s.label + i}>
      {i ? ", " : ""}
      {s.url ? (
        <a href={s.url} target="_blank" rel="noreferrer">
          {s.label}
        </a>
      ) : (
        s.label
      )}
    </span>
  ));
}

export default function InsightSources() {
  const [cases, setCases] = useState<Cases[]>([]);
  const [cards, setCards] = useState<ReadCard[]>([]);
  useEffect(() => {
    fetch("/api/market-read")
      .then((r) => r.json())
      .then((j) => setCards(((j.cards ?? []) as ReadCard[]).filter((c) => c.sources?.length)))
      .catch(() => undefined);
    fetch("/api/thesis")
      .then((r) => r.json())
      .then((j) => setCases(j.list ?? []))
      .catch(() => undefined);
  }, []);
  return (
    <>
      {cards.length > 0 && (
        <>
      <p>
        <b>Behind the insights showing now</b>
      </p>
      <ul>
        {cards.map((c) => (
          <li key={c.id}>
            {c.headline}:{" "}
            <Links of={c.sources!} />
          </li>
        ))}
      </ul>
        </>
      )}
      {cases.length > 0 && (
        <>
          <p>
            <b>Behind the bull and bear cases</b>
          </p>
          <ul>
            {cases.map((c) => (
              <li key={c.symbol}>
                {c.name}: <Links of={c.sources} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
