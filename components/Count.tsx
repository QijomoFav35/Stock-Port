"use client";
/**
 * A number that counts to its new value instead of jumping. It never counts on first sight, and it jumps when the unit
 * changes. Not for amounts of a trade, fees, limits, liquidation prices or anything someone is about to sign: those always show the real value.
 */
import { useEffect, useRef, useState } from "react";
import { calm } from "@/lib/motion";

const NUMBER = /\d[\d,]*(?:\.\d+)?/;
function split(text: string) {
  const m = NUMBER.exec(text);
  if (!m) return;
  return { before: text.slice(0, m.index), n: Number(m[0].replace(/,/g, "")), after: text.slice(m.index + m[0].length), dp: m[0].split(".")[1]?.length ?? 0, commas: m[0].includes(",") };
}

export default function Count({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  const at = useRef(text);
  useEffect(() => {
    const a = split(at.current);
    const b = split(text);
    const show = (t: string) => {
      at.current = t;
      setShown(t);
    };
    if (!a || !b || a.n === b.n || a.before !== b.before || a.after !== b.after || calm() || document.hidden) return show(text);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - start) / 420));
      if (p === 1) return show(text);
      const n = a.n + (b.n - a.n) * (1 - (1 - p) ** 3);
      show(b.before + n.toLocaleString("en-US", { minimumFractionDigits: b.dp, maximumFractionDigits: b.dp, useGrouping: b.commas || a.commas }) + b.after);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [text]);
  return <>{shown}</>;
}
