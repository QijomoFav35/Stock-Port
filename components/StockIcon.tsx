"use client";
import { useState } from "react";
import { stockIcon } from "@/lib/stockIcons";

/** Stock logo stored in this site. If there is no file for it, nothing renders so the ticker badge underneath shows. */
export default function StockIcon({ symbol }: { symbol: string }) {
  const [broken, setBroken] = useState(false);
  const src = stockIcon(symbol);
  if (!src || broken) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" decoding="async" onError={() => setBroken(true)} />;
}
