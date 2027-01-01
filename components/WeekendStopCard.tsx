"use client";
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { useWeekendStop } from "@/hooks/useWeekendStop";
import { STOP_DEFAULTS, STOP_FLOORS } from "@/lib/weekendStop";
import { Bone, BoneBox } from "@/components/Skeleton";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

/** How far collateral can fall before liquidation at a given health factor. */
const cushion = (hf: number) => Math.round((1 - 1 / hf) * 100);

/** Weekend Stop: sells just enough stock over the weekend to keep the loan safe at Monday's open. */
export default function WeekendStopCard() {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const s = useWeekendStop(walletClient, address);
  const st = s.state;
  const [symbol, setSymbol] = useState<string>();
  const [floor, setFloor] = useState<number>(STOP_DEFAULTS.floor);
  const busy = s.status === "confirming" || s.status === "pending";

  useEffect(() => {
    if (!st) return;
    if (st.on && st.symbol) {
      setSymbol(st.symbol);
      if (st.floor > 0) setFloor(Math.round(st.floor * 10) / 10);
    } else if (!symbol && st.holdings[0]) setSymbol(st.holdings[0].symbol);
    // Re-sync only when the onchain stop changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.on, st?.symbol, st?.floor, st?.holdings.length]);

  const target = Math.max(STOP_DEFAULTS.target, floor + 0.3);

  return (
    <section className="card pad">
      <div className="card-title">{tr("Weekend Stop")}</div>
      {!s.deployed ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>{tr("Launching soon.")}</p>
      ) : !address ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>{tr("Turn it on once your wallet is connected.")}</p>
      ) : !st ? (
        <div style={{ marginTop: 18 }}>
          <BoneBox label="Loading…">
            <Bone w={60} />
            <Bone w="100%" h={52} />
            <Bone w={180} />
            <Bone w="100%" h={64} />
          </BoneBox>
        </div>
      ) : !st.holdings.length ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>{tr("No loan yet.")}</p>
      ) : (
        <>
          {st.on && (
            <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 12, display: "grid", gap: 8, fontSize: 14 }}>
              <div className="rule">
                <span>{tr("Status")}</span>
                <span style={{ fontWeight: 600 }}>{st.ready ? tr("Stepping in") : tr(`On · ${st.symbol}`)}</span>
              </div>
              {st.health !== undefined && (
                <div className="rule">
                  <span>{tr("Health factor")}</span>
                  <span className="num">{st.health.toFixed(2)}</span>
                </div>
              )}
              {st.projected !== undefined && (
                <div className="rule">
                  <span>{tr("At weekend price")}</span>
                  <span className="num">{st.projected.toFixed(2)}</span>
                </div>
              )}
              <div className="rule">
                <span>{tr("Steps in under")}</span>
                <span className="num">{st.floor.toFixed(2)}</span>
              </div>
            </div>
          )}

          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 18 }}>{tr("Stock")}</div>
          <div className="presets" role="radiogroup" aria-label={tr("Stock")}>
            {st.holdings.map((h) => (
              <button
                key={h.symbol}
                type="button"
                role="radio"
                aria-checked={symbol === h.symbol}
                className={`preset${symbol === h.symbol ? " on" : ""}`}
                disabled={busy}
                onClick={() => setSymbol(h.symbol)}
              >
                <span className="preset-name">{tr(h.symbol)}</span>
              </button>
            ))}
          </div>

          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 14 }}>{tr("Step in under health factor")}</div>
          <div className="presets" role="radiogroup" aria-label={tr("Trigger")}>
            {STOP_FLOORS.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={floor === f}
                className={`preset${floor === f ? " on" : ""}`}
                disabled={busy}
                onClick={() => setFloor(f)}
              >
                <span className="preset-name num">{f.toFixed(1)}</span>
                <span className="preset-body">{tr.rich("{0}% cushion", cushion(f))}</span>
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
            <button
              aria-busy={Boolean(busy) || undefined}
              className="btn btn-blue"
              style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              disabled={!symbol || busy || !s.builderCodeConfigured}
              onClick={() => symbol && s.arm(symbol, floor, target, STOP_DEFAULTS.slippageBps)}
            >
              {busy ? tr(s.step) ?? tr("Working…") : st.on ? tr("Update Weekend Stop") : tr("Turn on Weekend Stop")}
            </button>
            {st.on && (
              <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={busy} onClick={() => s.disarm()}>{tr("Turn off")}</button>
            )}
          </div>
          {s.status === "success" && (
            <Success kind="weekend" />
          )}
        </>
      )}
      {s.error && <p className="err" role="alert">{tr(s.error)}</p>}
    </section>
  );
}
