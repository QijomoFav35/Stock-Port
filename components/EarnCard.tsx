"use client";
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useEarn } from "@/hooks/useEarn";

const usd = (raw: bigint) => "$" + Number(formatUnits(raw, 6)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (x: number) => (x * 100).toFixed(2) + "%";

export type EarnRates = { base: number; reward: number; rewardEnds?: string };

/** Earn: lend USDC to stock borrowers. */
export default function EarnCard({ rates, geoBlocked }: { rates?: EarnRates; geoBlocked: boolean }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const e = useEarn(walletClient, address);
  const [mode, setMode] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("");
  const busy = e.status === "confirming" || e.status === "pending";

  let raw = 0n;
  try {
    raw = amount.trim() ? parseUnits(amount.trim(), 6) : 0n;
  } catch {
    raw = -1n;
  }
  const max = mode === "in" ? e.state?.wallet ?? 0n : e.state?.supplied ?? 0n;
  const valid = raw > 0n && raw <= max;
  const total = rates ? rates.base + rates.reward : undefined;
  const ends = rates?.rewardEnds ? new Date(rates.rewardEnds).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : undefined;

  return (
    <section className="card pad">
      <div className="card-title">Earn on USDC</div>
      <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
        This lends USDC. To earn rewards on stocks you hold, deposit them on <a href="/borrow">Borrow</a> and leave the loan at $0.
      </p>
      <p className="muted" style={{ marginTop: 4, fontSize: 13 }}>
        By lending you confirm you&apos;re 18 or older and eligible under our <a href="/terms">terms</a>.
      </p>
      {total !== undefined ? (
        <div className="disp num" style={{ fontSize: "clamp(34px, 10vw, 48px)", marginTop: 8 }}>
          {pct(total)} APY
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 8 }}>The rate is unavailable right now. Try again in a minute.</p>
      )}
      {rates && (
        <p className="muted" style={{ marginTop: 4, fontSize: 14 }}>
          <span className="num">{pct(rates.base)}</span> paid by stock borrowers
          {rates.reward > 0 && (
            <>
              {" "}
              + <span className="num">{pct(rates.reward)}</span> rewards{ends ? ` until ${ends}` : ""}
            </>
          )}
        </p>
      )}

      {geoBlocked ? (
        <p className="muted" style={{ marginTop: 14, fontSize: 14 }}>
          Not available in your region.
        </p>
      ) : !address ? (
        <div style={{ marginTop: 14 }}>
          <ConnectPrompt />
        </div>
      ) : (
        <>
          {e.state && e.state.supplied > 0n && (
            <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 14, fontSize: 14 }}>
              <div className="rule">
                <span>Earning</span>
                <span className="num" style={{ fontWeight: 600 }}>
                  {usd(e.state.supplied)}
                </span>
              </div>
            </div>
          )}

          <div className="presets" role="tablist" aria-label="Deposit or withdraw" style={{ marginTop: 14 }}>
            {(["in", "out"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={`preset${mode === m ? " on" : ""}`}
                disabled={busy}
                onClick={() => {
                  setMode(m);
                  setAmount("");
                }}
              >
                <span className="preset-name">{m === "in" ? "Deposit" : "Withdraw"}</span>
              </button>
            ))}
          </div>

          <label className="field" style={{ display: "block", marginTop: 14 }}>
            <span style={{ display: "flex", justifyContent: "space-between" }}>
              <span>USDC</span>
              <button type="button" className="linkish num" disabled={busy || max === 0n} onClick={() => setAmount(formatUnits(max, 6))}>
                Max {usd(max)}
              </button>
            </span>
            <input className="input num" inputMode="decimal" placeholder="0" value={amount} onChange={(x) => setAmount(x.target.value)} disabled={busy} />
          </label>
          {raw > max && <p className="err" role="alert">More than you have.</p>}

          <button
            aria-busy={Boolean(busy) || undefined}
            className="btn btn-blue"
            style={{ width: "100%", height: 54, fontSize: 16, marginTop: 14 }}
            disabled={!valid || busy || !e.builderCodeConfigured}
            onClick={() => (mode === "in" ? e.deposit(raw) : e.withdraw(raw))}
          >
            {busy ? e.step ?? "Working…" : mode === "in" ? "Deposit" : "Withdraw"}
          </button>

          {e.status === "success" && (
            <div style={{ marginTop: 12, fontSize: 14 }}>
              Done.{" "}
              {e.hashes.map((h) => (
                <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>
                  View tx
                </a>
              ))}
            </div>
          )}
        </>
      )}
      {e.error && <p className="err" role="alert">{e.error}</p>}
      <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
        Variable rate. Withdraw anytime the pool has free USDC. <a href="/docs#earn">How it works</a>
      </p>
    </section>
  );
}
