"use client";
import { useEffect, useState } from "react";
import { basescanAddress } from "@/lib/basescan";
import { useTr } from "@/components/LangProvider";

type Stats = {
  deployed: boolean;
  address?: string;
  guarded?: number;
  totalRepaid?: string;
  protectCount?: number;
  recent?: { user: string; at: number }[];
  lastCheck?: { at: number; checked: number; atRisk: number } | null;
};

/** Same switch as lib/loanGuard.ts, read here so this page doesn't load the loan code. */
const GUARD_PREVIEW = process.env.NEXT_PUBLIC_GUARD_PREVIEW === "1" && !process.env.NEXT_PUBLIC_LOAN_GUARD_ADDRESS;

const usd = (raw: string) => "$" + (Number(raw || "0") / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });
function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

function sample(): Stats {
  const now = Date.now();
  return {
    deployed: true,
    guarded: 12,
    protectCount: 3,
    totalRepaid: String(1840 * 1e6),
    recent: [
      { user: "0x9e37…E647", at: now - 95 * 60_000 },
      { user: "0x7a10…3b2c", at: now - 3 * 86_400_000 },
      { user: "0x41c2…09aa", at: now - 6 * 86_400_000 },
    ],
    lastCheck: { at: now - 2 * 60_000, checked: 12, atRisk: 0 },
  };
}

/** Public log for Loan Guard. Totals and top-ups are read onchain; anyone can check them on Basescan. */
/** `titled` wraps it in its own card with a heading, shown only when there is something to show. */
export default function GuardLog({ titled = false }: { titled?: boolean }) {
  const tr = useTr();
  const [stats, setStats] = useState<Stats>();

  useEffect(() => {
    if (GUARD_PREVIEW) {
      setStats(sample());
      return;
    }
    let live = true;
    const load = () =>
      fetch("/api/guard/stats")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((s: Stats) => {
          if (live) setStats(s);
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  if (!stats?.deployed) return null;
  const recent = stats.recent ?? [];

  return (
    <div className={titled ? "card pad" : undefined} style={{ marginTop: titled ? 16 : 12 }}>
      {titled && <div className="eyebrow" style={{ marginBottom: 12 }}>{tr("Guard Agent log")}</div>}
      <div className="grid-3">
        {[
          ["Guards set up", String(stats.guarded ?? 0)],
          ["Top-ups", String(stats.protectCount ?? 0)],
          ["USDC repaid", usd(stats.totalRepaid ?? "0")],
        ].map(([k, v]) => (
          <div key={k} className="soft stat">
            <div className="stat-k">{tr(k)}</div>
            <div className="num stat-v">{tr(v)}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 12, fontSize: 13, display: "grid", gap: 6 }}>
        <div className="muted">
          {GUARD_PREVIEW ? tr("Agent log · sample data. ") : tr("Agent log. ")}
          {stats.lastCheck
            ? tr(`Last check ${tr(ago(stats.lastCheck.at))}. Loans: ${stats.lastCheck.checked}. Under trigger: ${stats.lastCheck.atRisk}.`)
            : tr("The Guard Agent checks every guarded loan every few minutes.")}
        </div>
        {recent.map((r) => (
          <div key={r.user + r.at} className="rule" style={{ minHeight: 44, fontSize: 13 }}>
            <span>
              <span className="num">{tr(r.user)}</span>{" "}{tr("topped up")}</span>
            <span className="num">{tr(ago(r.at))}</span>
          </div>
        ))}
        {stats.address && (
          <a href={`${basescanAddress(stats.address as `0x${string}`)}#events`} target="_blank" rel="noreferrer">{tr("Every top-up is a public Protected event on Basescan")}</a>
        )}
      </div>
    </div>
  );
}
