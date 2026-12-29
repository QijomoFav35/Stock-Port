"use client";
import { useEffect, useRef, useState } from "react";
import type { AgentReport, LoanView } from "@/lib/guardAgent";
import { signedPct } from "@/lib/format";
import { SESSION_LABEL, sessionAt } from "@/lib/marketSession";
import { useTr } from "@/components/LangProvider";

function dur(ms: number) {
  const h = Math.floor(ms / 3600_000);
  if (h >= 48) return `${Math.round(h / 24)}d`;
  if (h >= 1) return `${h}h ${Math.round((ms % 3600_000) / 60_000)}m`;
  return `${Math.max(1, Math.round(ms / 60_000))}m`;
}
function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}
const DECISION: Record<LoanView["decision"], { label: string; cls: string }> = {
  protect: { label: "Repaying", cls: "ag-protect" },
  warn: { label: "Watching", cls: "ag-warn" },
  hold: { label: "No action needed", cls: "ag-hold" },
};

/** The Guard Agent at work: market clock, NAV gaps, its reasoning log and the loans it is watching. */
export default function GuardAgent() {
  const tr = useTr();
  const [r, setR] = useState<AgentReport>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const seen = useRef<Set<string>>(new Set());
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/agent")
        .then((x) => (x.ok ? x.json() : Promise.reject(new Error(String(x.status)))))
        .then((rep: AgentReport) => {
          if (!live) return;
          const first = seen.current.size === 0;
          const added = new Set<string>();
          for (const l of rep.log) {
            const k = l.at + l.text;
            if (!first && !seen.current.has(k)) added.add(k);
            seen.current.add(k);
          }
          setFresh(added);
          setR(rep);
          setFailed(false);
        })
        .catch(() => live && setFailed(true));
    load();
    const id = setInterval(load, 30_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    setNow(Date.now());
    return () => {
      live = false;
      clearInterval(id);
      clearInterval(tick);
    };
  }, []);

  return (
    <div className="card pad ag">
      <div className="ag-head">
        <span className="live-dot" aria-hidden="true" />
        <span className="card-title">{tr("Guard Agent")}</span>
        {r && (
          <span className={`ag-clock ${r.marketClosed ? "ag-closed" : ""}`}>
            {r.marketClosed ? tr("NAV frozen") : tr(SESSION_LABEL[sessionAt(now || r.at)])}
            {r.flipInMs > 0 && now > 0 && tr(` · ${r.marketClosed ? "resumes" : "weekend shield"} in ${dur(Math.max(0, r.flipInMs - (now - r.at)))}`)}
          </span>
        )}
      </div>

      {!r && !failed && <p className="muted" style={{ marginTop: 14 }}>{tr("The agent is reading Base…")}</p>}
      {!r && failed && <p className="err" role="alert">{tr("Couldn't reach the agent right now.")}</p>}

      {r && (
        <>
          <div className="grid-3" style={{ marginTop: 14 }}>
            {[
              ["Open stock loans", String(r.borrowers)],
              ["Open loans guarded", String(r.guarded)],
              ["Flagged right now", String(r.loans.filter((l) => l.decision !== "hold").length)],
            ].map(([k, v]) => [k, r.scanReady || v !== "0" ? v : "…"]).map(([k, v]) => (
              <div key={k}>
                <div className="stat-k">{tr(k)}</div>
                <div className="num stat-v">{tr(v)}</div>
              </div>
            ))}
          </div>

          {r.loans.length > 0 && (
            <details className="fold">
              <summary>{tr.rich("Loans on watch ({0})", r.loans.length)}</summary>
              <div className="ag-loans">
                {r.loans.map((l) => (
                  <div key={l.user} className="ag-loan">
                    <span className="num">{tr(l.user)}</span>
                    <span className="muted ag-mix">{tr(l.collateral.join(" · "))}</span>
                    <span className="num">
                      {l.health.toFixed(2)} → <b>{l.projected.toFixed(2)}</b>
                    </span>
                    {l.guarded && <span className="live-tag">{tr("Guarded")}</span>}
                    <span className={`ag-dec ${DECISION[l.decision].cls}`}>{tr(DECISION[l.decision].label)}</span>
                    <span className="muted ag-why">{tr(l.why)}</span>
                  </div>
                ))}
              </div>
              <p className="muted" style={{ fontSize: 12, margin: "12px 0 0" }}>{tr("Health now, then where live prices point at the next open.")}</p>
            </details>
          )}
          {r.drift.length > 0 && (
            <details className="fold">
              <summary>{tr("Pool prices vs NAV")}</summary>
              <div className="ag-drift">
                {r.drift.slice(0, 8).map((d) => (
                  <span key={d.symbol} className="num">
                    {tr(d.symbol)} <b>{signedPct(d.pct, 2)}</b>
                  </span>
                ))}
              </div>
            </details>
          )}
          <details className="fold">
            <summary>{tr("Agent log")}</summary>
            <div className="ag-log">
              {r.log.slice(0, 10).map((l) => (
                <div key={l.at + l.text} className={`ag-line${fresh.has(l.at + l.text) ? " live-new" : ""}`}>
                  <span className="num muted ag-time">{now ? tr(ago(now - l.at)) : ""}</span>
                  <span>{tr(l.text)}</span>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
