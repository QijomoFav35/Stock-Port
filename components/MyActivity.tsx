"use client";
/** "My activity": the connected wallet's own Stock Port txs, found onchain by our Builder Code. Each links to Basescan. */
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import ConnectButton from "@/components/ConnectButton";
import type { UsageKind, WalletActivity } from "@/lib/usage";

const LABEL: Record<UsageKind, string> = { trade: "Buy or switch", borrow: "Aave loan", guard: "Loan Guard", autopilot: "AutoPilot", spend: "Spend Agent", crew: "Crew" };

function ago(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export default function MyActivity() {
  const { address } = useAccount();
  const [data, setData] = useState<WalletActivity | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    if (!address) return;
    let dead = false;
    const pull = () =>
      fetch(`/api/stats/wallet?address=${address}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((j: WalletActivity) => {
          if (!dead) {
            setData(j);
            setErr(false);
          }
        })
        .catch(() => {
          if (!dead) setErr(true);
        });
    setData(null);
    pull();
    const t = setInterval(() => {
      if (!document.hidden) pull();
    }, 60_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [address]);

  if (!address) {
    return (
      <div className="card pad" style={{ textAlign: "center" }}>
        <p className="muted" style={{ marginTop: 0 }}>Connect your wallet to see your own Stock Port txs. Nothing is signed on this page.</p>
        <div style={{ maxWidth: 320, margin: "16px auto 0" }}>
          <ConnectButton full />
        </div>
      </div>
    );
  }
  if (err && !data) return <p className="err" role="alert">Couldn&apos;t read your activity right now. Try again in a minute.</p>;
  if (!data) return <div className="card pad muted">Reading your txs on Base…</div>;
  if (!data.configured) return <div className="card pad muted">Activity isn&apos;t available on this server yet.</div>;

  const total = data.txs.length;
  return (
    <div className="card pad">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16, textAlign: "center" }}>
        {(Object.keys(LABEL) as UsageKind[]).map((k) => (
          <div key={k}>
            <div className="muted" style={{ fontSize: 13 }}>
              {LABEL[k]}
            </div>
            <div className="num" style={{ fontSize: 24 }}>
              {data.byKind[k]}
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
        {total === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            No Stock Port txs from this wallet yet.{data.behind > 300 ? " We're still reading older blocks, so check back in a minute." : ""}
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {data.txs.map((t) => (
              <a
                key={t.hash}
                href={`https://basescan.org/tx/${t.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: "flex", justifyContent: "space-between", gap: "4px 12px", flexWrap: "wrap", fontSize: 14, color: "var(--ink)", padding: "6px 0" }}
              >
                <span style={{ fontWeight: 600 }}>{LABEL[t.kind]}</span>
                <span className="num muted">
                  {t.hash.slice(0, 8)}…{t.hash.slice(-4)} · {ago(t.ago)}
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
      <p className="muted" style={{ fontSize: 12, margin: "12px 0 0" }}>
        Found onchain by the Stock Port Builder Code. Every row opens on Basescan.
      </p>
    </div>
  );
}
