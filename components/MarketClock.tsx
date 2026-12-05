"use client";
/**
 * Weekend gap clock. Tokenized stocks trade 24/7 onchain, but the reference price (NAV) stops when
 * US markets close for the weekend, so a loan can be hit by a Monday-open gap. Same rule as LoanGuard.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { marketClosed, untilFlip } from "@/lib/marketClock";
import { useT } from "@/components/LangProvider";

function span(ms: number) {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h ${m}m` : `${h}h ${m}m`;
}

export default function MarketClock({ guardLink = true }: { guardLink?: boolean }) {
  const t = useT();
  const [now, setNow] = useState<number>();
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  if (now === undefined) return <div className="skel" style={{ minHeight: 76, borderRadius: 24 }} aria-hidden="true" />;

  const closed = marketClosed(now);
  const left = span(untilFlip(now));
  return (
    <div
      className="card pad"
      style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, justifyContent: "space-between", background: closed ? "var(--ink)" : undefined, color: closed ? "#fff" : undefined }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <span
          className="tag"
          style={{ background: closed ? "var(--yellow)" : "var(--lime)", color: "var(--ink)", fontSize: 11, padding: "4px 10px", whiteSpace: "nowrap" }}
        >
          {closed ? t("clock.closed") : t("clock.open")}
        </span>
        <div style={{ fontSize: 14, lineHeight: 1.45 }}>
          {t(closed ? "clock.closedLine" : "clock.openLine", { left })}
        </div>
      </div>
      {guardLink && (
        <Link href="/borrow#guard" style={{ fontSize: 14, fontWeight: 600, color: closed ? "var(--lime)" : "var(--blue)", whiteSpace: "nowrap" }}>
          {closed ? t("clock.onDuty") : t("clock.guard")}
        </Link>
      )}
    </div>
  );
}
