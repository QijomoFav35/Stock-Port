"use client";
/** The pages behind today's market insights, listed in the docs instead of on the cards. */
import { useEffect, useState } from "react";
import type { ReadCard } from "@/lib/readCards";

export default function InsightSources() {
  const [cards, setCards] = useState<ReadCard[]>([]);
  useEffect(() => {
    fetch("/api/market-read")
      .then((r) => r.json())
      .then((j) => setCards(((j.cards ?? []) as ReadCard[]).filter((c) => c.sources?.length)))
      .catch(() => undefined);
  }, []);
  if (!cards.length) return null;
  return (
    <>
      <p>
        <b>Behind the insights showing now</b>
      </p>
      <ul>
        {cards.map((c) => (
          <li key={c.id}>
            {c.headline}:{" "}
            {c.sources!.map((s, i) => (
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
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
