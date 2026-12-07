"use client";
/**
 * Home: latest Stock Port transactions on Base, as a small feed that keeps moving (like base.org/payments).
 * The rows are real txs found onchain by our Builder Code (/api/stats), newest first, each linking to Basescan.
 * The list scrolls upward in a loop and pauses on hover; new txs appear at the top on the next refresh.
 */
import { useEffect, useState } from "react";
import { basescanTx } from "@/lib/txGuard";
import type { UsageKind, UsageSummary } from "@/lib/usage";

export type FeedTx = { hash: `0x${string}`; kind: UsageKind; wallet: string; ago: number };

const KIND: Record<UsageKind, string> = {
  trade: "Basket buy",
  borrow: "Loan",
  guard: "Loan Guard",
  autopilot: "AutoPilot",
  spend: "Spend Agent",
  crew: "Community",
};
const VISIBLE = 4;
const SECONDS_PER_ROW = 3;

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 172800) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export default function TxFeed({ initial }: { initial: FeedTx[] }) {
  const [rows, setRows] = useState(initial);
  // Ages come from the server as "ms before the server's latest block"; we add the time since we fetched them.
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/stats")
        .then((r) => (r.ok ? (r.json() as Promise<UsageSummary>) : Promise.reject(new Error(String(r.status)))))
        .then((u) => {
          if (!live || !u.recent?.length) return;
          setRows(u.recent.map((t) => ({ hash: t.hash, kind: t.kind, wallet: t.wallet, ago: t.ago })));
          setFetchedAt(Date.now());
        })
        .catch(() => undefined);
    const poll = setInterval(load, 30_000);
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => {
      live = false;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  if (!rows.length) return null;
  const moving = rows.length > VISIBLE;
  const row = (t: FeedTx, i: number, hidden = false) => (
    <a
      key={`${t.hash}-${i}`}
      href={basescanTx(t.hash)}
      target="_blank"
      rel="noreferrer"
      className="txf-row"
      tabIndex={hidden ? -1 : undefined}
      aria-hidden={hidden || undefined}
    >
      <span className="txf-kind">{KIND[t.kind]}</span>
      <span className="mono txf-wallet">{t.wallet}</span>
      <span className="txf-ago">{ago(t.ago + (now - fetchedAt))}</span>
    </a>
  );

  return (
    <section className="txf" aria-label="Latest Stock Port transactions on Base">
      <div className="txf-head">
        <span>Latest transactions</span>
        <span className="txf-net">
          <span className="live" aria-hidden="true" /> Base mainnet
        </span>
      </div>
      <div className={`txf-view${moving ? " txf-moving" : ""}`} style={{ height: Math.min(rows.length, VISIBLE) * 40 }}>
        <div className="txf-track" style={moving ? { animationDuration: `${rows.length * SECONDS_PER_ROW}s` } : undefined}>
          {rows.map((t, i) => row(t, i))}
          {moving && rows.map((t, i) => row(t, i + rows.length, true))}
        </div>
      </div>
    </section>
  );
}
