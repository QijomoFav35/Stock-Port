"use client";
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { AssetButton, AssetLines, AssetPanel, AssetQuick, AssetTabs, inputAmount } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useEarn } from "@/hooks/useEarn";
import Success from "@/components/Success";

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
      ) : (
        <div style={{ marginTop: 16 }}>
          <AssetTabs
            label="Deposit or withdraw"
            tabs={[
              ["in", "Deposit"],
              ["out", "Withdraw"],
            ]}
            on={mode}
            disabled={busy}
            onChange={(m) => {
              setMode(m);
              setAmount("");
            }}
          />
          <AssetPanel
            label={mode === "in" ? "Deposit" : "Withdraw"}
            value={amount}
            onChange={setAmount}
            disabled={busy}
            quick={max > 0n && <AssetQuick onPick={(p) => setAmount(inputAmount((max * BigInt(p)) / 100n, 6))} disabled={busy} />}
            foot={raw > 0n ? usd(raw) : undefined}
            right={
              address && (
                <>
                  {mode === "in" ? "Balance" : "Deposited"} {e.state ? usd(max) : "…"}
                </>
              )
            }
          >
            <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
          </AssetPanel>
          {(total !== undefined || (e.state && e.state.supplied > 0n)) && (
            <AssetLines
              rows={[
                ...(total !== undefined ? ([["APY, variable", pct(total)]] as [string, string][]) : []),
                ...(e.state && e.state.supplied > 0n ? ([["Earning now", usd(e.state.supplied)]] as [string, string][]) : []),
              ]}
            />
          )}
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to earn." />
            </div>
          ) : (
            <button type="button" aria-busy={busy || undefined} className="btn btn-blue ax-cta" disabled={!valid || busy || !e.builderCodeConfigured} onClick={() => (mode === "in" ? e.deposit(raw) : e.withdraw(raw))}>
              {busy ? (e.step ?? "Working…") : raw > max ? (mode === "in" ? "Not enough USDC" : "More than you deposited") : raw <= 0n ? "Enter an amount" : mode === "in" ? "Deposit" : "Withdraw"}
            </button>
          )}

          {e.status === "success" && (
            <Success kind="earn" />
          )}
        </div>
      )}
      {e.error && <p className="err" role="alert">{e.error}</p>}
      <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
        Variable rate. Withdraw anytime the pool has free USDC. <a href="/docs#earn">How it works</a>
      </p>
    </section>
  );
}
