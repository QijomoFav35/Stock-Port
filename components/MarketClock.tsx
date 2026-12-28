"use client";
/**
 * Market clock. The badge and countdown follow NYSE hours (lib/marketSession.ts). Over weekends and holidays the
 * reference price (NAV) stops, so a loan can be hit by a gap at the open: that line uses the same window as LoanGuard.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { marketClosed, untilFlip } from "@/lib/marketClock";
import { nextClose, nextOpen, sessionAt } from "@/lib/marketSession";
import { useT } from "@/components/LangProvider";

function span(ms: number) {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h ${m}m` : `${h}h ${m}m`;
}

export default function MarketClock({ guardLink = true }: { guardLink?: boolean }) {
  const t = useT();
  // Rendered on the server with the server clock, so the banner is there on first paint (no empty box). That page can be
  // minutes old, and React leaves the server's text alone on hydration, so the banner is drawn again once (`key`).
  const [now, setNow] = useState<number>(() => Date.now());
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const session = sessionAt(now);
  const open = session === "open";
  const closed = !open && marketClosed(now); // NAV frozen
  const left = span(open ? nextClose(now) - now : closed ? untilFlip(now) : nextOpen(now) - now);
  const badge = open ? "clock.open" : session === "pre-market" ? "clock.pre" : session === "after-hours" ? "clock.after" : "clock.closed";
  return (
    <div
      key={mounted ? "now" : "server"}
      suppressHydrationWarning
      className="card pad"
      style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, justifyContent: "space-between", background: closed ? "var(--ink)" : undefined, color: closed ? "#fff" : undefined }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <span
          suppressHydrationWarning
          className="tag"
          style={{ background: open ? "var(--lime)" : "var(--yellow)", color: "var(--ink)", fontSize: 11, padding: "4px 10px", whiteSpace: "nowrap" }}
        >
          {t(badge)}
        </span>
        <div suppressHydrationWarning style={{ fontSize: 14, lineHeight: 1.45 }}>
          {t(open ? "clock.openLine" : closed ? "clock.closedLine" : "clock.opensLine", { left })}
        </div>
      </div>
      {guardLink && (
        <Link suppressHydrationWarning href="/protect#guard" style={{ fontSize: 14, fontWeight: 600, color: closed ? "var(--lime)" : "var(--blue)", whiteSpace: "nowrap" }}>
          {closed ? t("clock.onDuty") : t("clock.guard")}
        </Link>
      )}
    </div>
  );
}
