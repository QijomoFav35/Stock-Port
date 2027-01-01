"use client";
/** "My activity": the connected wallet's own Stock Port txs, found onchain by our Builder Code. Each links to Basescan. */
import { Bone, BoneBox, BoneRows } from "@/components/Skeleton";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import type { UsageKind, WalletActivity } from "@/lib/usage";
import { useTr } from "@/components/LangProvider";

const LABEL: Record<UsageKind, string> = { trade: "Buy or switch", borrow: "Loan", guard: "Loan Guard", autopilot: "AutoPilot", spend: "Spend Agent", crew: "Community" };

function ago(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export default function MyActivity() {
  const tr = useTr();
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
        <ConnectPrompt text="Connect your wallet to see your activity." />
      </div>
    );
  }
  if (err && !data) return <p className="err" role="alert">{tr("Couldn't read your activity right now. Try again in a minute.")}</p>;
  if (!data) {
    return (
      <BoneBox label="Reading your txs on Base…">
        <div className="card pad">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16, justifyItems: "center" }}>
            {Object.keys(LABEL).map((k) => (
              <span key={k} className="bone-name" style={{ justifyItems: "center" }}>
                <Bone w={84} h={13} />
                <Bone w={36} h={24} />
              </span>
            ))}
          </div>
          <div style={{ marginTop: 18 }}>
            <BoneRows n={4} />
          </div>
        </div>
      </BoneBox>
    );
  }
  if (!data.configured) return <div className="card pad muted">{tr("Activity isn't available on this server yet.")}</div>;

  const total = data.txs.length;
  return (
    <div className="card pad">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16, textAlign: "center" }}>
        {(Object.keys(LABEL) as UsageKind[]).map((k) => (
          <div key={k}>
            <div className="muted" style={{ fontSize: 13 }}>
              {tr(LABEL[k])}
            </div>
            <div className="num" style={{ fontSize: 24 }}>
              {data.byKind[k]}
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
        {total === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>{tr.rich("No Stock Port txs from this wallet yet.{0}", data.behind > 300 ? " We're still reading older blocks, so check back in a minute." : "")}</p>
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
                <span style={{ fontWeight: 600 }}>{tr(LABEL[t.kind])}</span>
                <span className="num muted">
                  {t.hash.slice(0, 8)}…{t.hash.slice(-4)} · {tr(ago(t.ago))}
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
      <p className="muted" style={{ fontSize: 12, margin: "12px 0 0" }}>{tr("Every row opens on Basescan.")}</p>
    </div>
  );
}
