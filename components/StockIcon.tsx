"use client";
import { useState } from "react";

/** Stock logo from our own /api/stock-icon route. If it can't load, it hides itself so the ticker badge underneath shows. */
export default function StockIcon({ symbol }: { symbol: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/stock-icon/${encodeURIComponent(symbol)}`} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
  );
}
