"use client";
/**
 * A label with a small "i" next to it. Tap or focus it to read what the word means, in plain words.
 * Labels without a glossary entry render as plain text, so it's safe to wrap any label.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const GLOSSARY: Record<string, string> = {
  health:
    "Your loan's safety score. At 1.00 or below, Aave can sell part of your stock to repay the loan. Higher is safer, and 1.5 or more is comfortable.",
  "health floor now":
    "The lowest health this action may leave. It's stricter while US markets are closed, because prices can jump at the Monday open.",
  collateral: "The stock you deposited on Aave to back your loan. It stays yours, and you get it back when you repay.",
  nav: "The stock's reference price from Chainlink, based on the real stock market. It freezes while US markets are closed.",
  loan: "USDC borrowed so far, plus interest. There's no due date.",
  basket: "What the stocks held on Aave are worth right now, at their reference price.",
  "max slippage": "The most the price may move against you during a trade. If it moves more, the trade cancels and you keep your money.",
  "past 7 days": "How much this basket's stocks moved over the last 7 days, weighted like the basket. Past results don't predict future ones.",
  "earn on aave now": "Rewards Aave pays right now for depositing these stocks, per year. The rate changes over time.",
  "borrow usdc": "What borrowing USDC on Aave costs per year right now, after Aave's rewards.",
};

const keyOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/\s*\(.*\)$/, "")
    .replace(/\s+vs nav$/, "")
    .trim();

export function explain(label: string): string | undefined {
  const k = keyOf(label);
  return GLOSSARY[k] ?? (/\bnav\b/.test(k) ? GLOSSARY.nav : undefined);
}

export default function Term({ label, children }: { label: string; children?: ReactNode }) {
  const text = explain(label);
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!text) return <>{children ?? label}</>;
  return (
    <span ref={ref} className="term">
      {children ?? label}
      <button
        type="button"
        className="term-i"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        i
      </button>
      {open && (
        <span id={id} role="tooltip" className="term-pop">
          {text}
        </span>
      )}
    </span>
  );
}
