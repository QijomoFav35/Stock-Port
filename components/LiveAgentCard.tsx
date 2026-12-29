"use client";
/** Our own agent, running on its stock-backed budget: what it paid for, what it decided, with Basescan receipts. */
import { useEffect, useState } from "react";
import { shortAddr } from "@/lib/format";
import { useTr } from "@/components/LangProvider";

type Log =
  | { on: false }
  | {
      on: true;
      agent: string;
      runs: { at: string; tx?: string; paid?: string; headline?: string; decision?: string; error?: string }[];
      onchain: { tx: string; usdc: number; healthAfter: number; memo: string }[];
    };

export default function LiveAgentCard() {
  const tr = useTr();
  const [log, setLog] = useState<Log>();
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/agent/live")
        .then((r) => r.json())
        .then((j: Log) => live && setLog(j))
        .catch(() => undefined);
    load();
    const id = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  if (!log || !log.on) return null;
  const last = log.runs.find((r) => r.decision);
  return (
    <div className="card pad" style={{ marginTop: 24, display: "grid", gap: 12, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span className="live" />
        <b>{tr("Live agent")}</b>
        <a className="mono muted" style={{ fontSize: 13 }} href={`https://basescan.org/address/${log.agent}`} target="_blank" rel="noreferrer">
          {shortAddr(log.agent)}
        </a>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>{tr("Buys the Monday gap brief with its stock-backed budget, then decides what it means for the loan.")}</p>
      {last && (
        <div className="soft" style={{ padding: 12, borderRadius: 14, fontSize: 14 }}>
          <div>{tr(last.headline)}</div>
          <div style={{ marginTop: 6, fontWeight: 600 }}>{tr(last.decision)}</div>
        </div>
      )}
      <div style={{ display: "grid", gap: 6 }}>
        {log.onchain.slice(0, 5).map((p) => (
          <a key={p.tx} href={`https://basescan.org/tx/${p.tx}`} target="_blank" rel="noreferrer" className="rule" style={{ minHeight: 44, fontSize: 13 }}>
            <span>{tr.rich("Paid ${0} · {1}", p.usdc.toFixed(2), p.memo.split(":")[0] === "gap" ? "gap brief" : p.memo)}</span>
            <span className="num">{tr.rich("health {0}", p.healthAfter.toFixed(2))}</span>
          </a>
        ))}
        {log.onchain.length === 0 && <p className="muted" style={{ fontSize: 13, margin: 0 }}>{tr("First run pending.")}</p>}
      </div>
    </div>
  );
}
