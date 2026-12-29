"use client";
import { useEffect, useState } from "react";
import type { UsageSummary } from "@/lib/usage";
import TxFeed from "@/components/TxFeed";
import { notDust } from "@/lib/txDust";
import Count from "@/components/Count";
import { useTr } from "@/components/LangProvider";

/** Live usage, read onchain and verified by Builder Code. Refreshes every minute and keeps catching up after a restart. */
export default function UsageBoard() {
  const tr = useTr();
  const [u, setU] = useState<UsageSummary & { signedIn?: number }>();
  const [err, setErr] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/stats")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((s: UsageSummary) => {
          if (!live) return;
          setU(s);
          setErr(false);
        })
        .catch(() => live && setErr(true));
    load();
    const id = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  if (err && !u) return <p className="err" role="alert">{tr("Couldn't read the chain right now. Try again in a minute.")}</p>;
  if (!u)
    return (
      <div className="grid-3" aria-busy="true" aria-label={tr("Reading Base")}>
        {["Txs via Stock Port", "Wallets", "Loans and Loan Guard"].map((k) => (
          <div key={k} className="soft stat">
            <div className="stat-k">{tr(k)}</div>
            <div className="skel stat-v" style={{ borderRadius: 8, height: "1em", width: 64 }} aria-hidden="true" />
          </div>
        ))}
      </div>
    );
  if (!u.configured) return <p className="muted">{tr("Usage tracking starts at launch.")}</p>;

  const by = u.byKind ?? { trade: 0, borrow: 0, guard: 0, autopilot: 0, spend: 0, crew: 0 };
  // The latest txs as the moving feed (it used to sit on the home page).
  const feed = (u.recent ?? []).filter(notDust);
  return (
    <div>
      <div className="grid-3" style={u.signedIn !== undefined ? { gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" } : undefined}>
        {[
          ...(u.signedIn !== undefined ? [["Signed-in users", String(u.signedIn)]] : []),
          ["Txs via Stock Port", String(u.txs ?? 0)],
          ["Wallets", String(u.wallets ?? 0)],
          ["Loans and Loan Guard", String(by.borrow + by.guard)],
        ].map(([k, v]) => (
          <div key={k} className="soft stat">
            <div className="stat-k">{tr(k)}</div>
            <div className="num stat-v"><Count text={v} /></div>
          </div>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>{tr.rich("{0} basket · {1} loan · {2} Loan Guard · {3} AutoPilot · {4} Spend Agent · {5} Communities txs. {6}", by.trade, by.borrow, by.guard, by.autopilot, by.spend, by.crew, u.stalled
          ? `Syncing: checked up to block ${u.scannedTo?.toLocaleString("en-US")}.`
          : u.behind && u.behind > 1000
            ? `Still catching up: checked up to block ${u.scannedTo?.toLocaleString("en-US")}.`
            : `Up to date as of block ${u.scannedTo?.toLocaleString("en-US")}.`)}</p>
      <div style={{ marginTop: 12 }}>
        {feed.length ? (
          <TxFeed initial={feed.map((t) => ({ hash: t.hash, kind: t.kind, wallet: t.wallet, amount: t.amount }))} />
        ) : (
          <p className="muted" style={{ fontSize: 13 }}>{tr("No txs yet. Be the first.")}</p>
        )}
      </div>
    </div>
  );
}
