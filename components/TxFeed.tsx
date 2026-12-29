"use client";
/**
 * Stats: latest Stock Port transactions on Base, as a small feed that keeps moving (like base.org/payments).
 * The rows are real txs found onchain by our Builder Code (/api/stats), newest first, each with the amount it
 * moved and a link to Basescan.
 * The list scrolls upward in a loop and pauses on hover; new txs appear at the top on the next refresh.
 */
import { useEffect, useState } from "react";
import { basescanTx } from "@/lib/basescan";
import type { TxAmount, UsageKind, UsageSummary } from "@/lib/usage";
import { notDust } from "@/lib/txDust";
import { useTr } from "@/components/LangProvider";

export type FeedTx = { hash: `0x${string}`; kind: UsageKind; wallet: string; amount?: TxAmount };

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

/** "$25.00", "$12,480" or "0.05 NVDAc". */
function amountText(a?: TxAmount) {
  if (!a) return "";
  if ("usd" in a) return "$" + a.usd.toLocaleString("en-US", { minimumFractionDigits: a.usd >= 10_000 ? 0 : 2, maximumFractionDigits: a.usd >= 10_000 ? 0 : 2 });
  return `${a.qty.toLocaleString("en-US", { maximumFractionDigits: a.qty >= 1 ? 2 : 4 })} ${a.symbol}`;
}

export default function TxFeed({ initial }: { initial: FeedTx[] }) {
  const tr = useTr();
  const [rows, setRows] = useState(initial);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/stats")
        .then((r) => (r.ok ? (r.json() as Promise<UsageSummary>) : Promise.reject(new Error(String(r.status)))))
        .then((u) => {
          const recent = u.recent?.filter(notDust) ?? [];
          if (!live || !recent.length) return;
          setRows(recent.map((t) => ({ hash: t.hash, kind: t.kind, wallet: t.wallet, amount: t.amount })));
        })
        .catch(() => undefined);
    const poll = setInterval(load, 30_000);
    return () => {
      live = false;
      clearInterval(poll);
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
      <span className="txf-kind">{tr(KIND[t.kind])}</span>
      <span className="mono txf-wallet">{tr(t.wallet)}</span>
      <span className="num txf-amt">{tr(amountText(t.amount))}</span>
    </a>
  );

  return (
    <section className="txf" aria-label={tr("Latest Stock Port transactions on Base")}>
      <div className="txf-head">
        <span>{tr("Latest transactions")}</span>
        <span className="txf-net">
          <span className="live" aria-hidden="true" />{" "}{tr("Base mainnet")}</span>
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
