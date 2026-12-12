"use client";
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { useWeekendStop } from "@/hooks/useWeekendStop";
import { STOP_DEFAULTS, STOP_FLOORS, WEEKEND_STOP } from "@/lib/weekendStop";
import { basescanAddress } from "@/lib/txGuard";

/** How far collateral can fall before liquidation at a given health factor. */
const cushion = (hf: number) => Math.round((1 - 1 / hf) * 100);

/** Weekend Stop: sells just enough stock over the weekend to keep the loan safe at Monday's open. */
export default function WeekendStopCard() {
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
      <div className="card-title">Weekend Stop</div>
      {!s.deployed ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          Launching soon.
        </p>
      ) : !address ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          Turn it on once your wallet is connected.
        </p>
      ) : !st ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          Loading…
        </p>
      ) : !st.holdings.length ? (
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          Borrow or Loop first. Weekend Stop protects stock you hold as collateral.
        </p>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 8, fontSize: 14 }}>
            Sells just enough stock over the weekend to keep your loan safe at Monday&apos;s open. No reserve needed.
          </p>
          {st.on && (
            <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 12, display: "grid", gap: 8, fontSize: 14 }}>
              <div className="rule">
                <span>Status</span>
                <span style={{ fontWeight: 600 }}>{st.ready ? "Stepping in" : `On · ${st.symbol}`}</span>
              </div>
              {st.health !== undefined && (
                <div className="rule">
                  <span>Health now</span>
                  <span className="num">{st.health.toFixed(2)}</span>
                </div>
              )}
              {st.projected !== undefined && (
                <div className="rule">
                  <span>At weekend price</span>
                  <span className="num">{st.projected.toFixed(2)}</span>
                </div>
              )}
              <div className="rule">
                <span>Steps in under</span>
                <span className="num">{st.floor.toFixed(2)}</span>
              </div>
            </div>
          )}

          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 18 }}>Stock</div>
          <div className="presets" role="radiogroup" aria-label="Stock">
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
                <span className="preset-name">{h.symbol}</span>
              </button>
            ))}
          </div>

          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 14 }}>Step in under health</div>
          <div className="presets" role="radiogroup" aria-label="Trigger">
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
                <span className="preset-body">{cushion(f)}% cushion</span>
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
              {busy ? s.step ?? "Working…" : st.on ? "Update Weekend Stop" : "Turn on Weekend Stop"}
            </button>
            {st.on && (
              <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={busy} onClick={() => s.disarm()}>
                Turn off
              </button>
            )}
          </div>
          {s.status === "success" && (
            <div style={{ marginTop: 12, fontSize: 14 }}>
              Done.{" "}
              {s.hashes.map((h) => (
                <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>
                  View tx
                </a>
              ))}
            </div>
          )}
        </>
      )}
      {s.error && <p className="err" role="alert">{s.error}</p>}
      <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
        Weekends and market holidays only. <a href="/docs#weekend-stop">How it works</a>
        {WEEKEND_STOP && (
          <>
            {" · "}
            <a href={basescanAddress(WEEKEND_STOP)} target="_blank" rel="noreferrer">
              Contract
            </a>
          </>
        )}
      </p>
    </section>
  );
}
