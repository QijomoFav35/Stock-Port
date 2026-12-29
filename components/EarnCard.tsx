"use client";
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { AssetButton, AssetLines, AssetPanel, AssetQuick, AssetTabs, inputAmount } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useEarn } from "@/hooks/useEarn";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

const usd = (raw: bigint) => "$" + Number(formatUnits(raw, 6)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Rounded as shown, so the rows add up to the total. */
const cents = (x: number) => Math.round(x * 10_000) / 10_000;
const pct = (x: number) => (x * 100).toFixed(2) + "%";

export type EarnRates = { base: number; reward: number; rewardEnds?: string };

/** Earn: lend USDC to stock borrowers. */
export default function EarnCard({ rates, geoBlocked }: { rates?: EarnRates; geoBlocked: boolean }) {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const e = useEarn(walletClient, address);
  const [mode, setMode] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState("");
  const [attest, setAttest] = useEligible();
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
      {geoBlocked ? (
        <p className="muted" style={{ marginTop: 14, fontSize: 14 }}>{tr("Not available in your region.")}</p>
      ) : (
        <div>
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
                  {mode === "in" ? tr("Balance") : tr("Deposited")} {e.state ? usd(max) : "…"}
                </>
              )
            }
          >
            <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
          </AssetPanel>
          <AssetLines
            rows={[
              ...(rates && rates.reward > 0
                ? ([
                    ["Lending APY", pct(cents(total!) - cents(rates.reward))],
                    [ends ? `Rewards until ${ends}` : "Rewards", `+${pct(rates.reward)}`],
                  ] as [string, string][])
                : []),
              [rates && rates.reward > 0 ? "Total APY" : "APY", total === undefined ? "Unavailable" : pct(total)],
              ...(e.state && e.state.supplied > 0n ? ([["Deposited", usd(e.state.supplied)]] as [string, string][]) : []),
            ]}
          />
          {mode === "in" && <Eligibility ok={attest} onChange={setAttest} />}
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to earn." />
            </div>
          ) : (
            <button type="button" aria-busy={busy || undefined} className="btn btn-blue ax-cta" disabled={!valid || (mode === "in" && !attest) || busy || !e.builderCodeConfigured} onClick={() => (mode === "in" ? e.deposit(raw) : e.withdraw(raw))}>
              {busy ? (tr(e.step) ?? tr("Working…")) : raw > max ? (mode === "in" ? tr("Not enough USDC") : tr("More than you deposited")) : raw <= 0n ? tr("Enter an amount") : mode === "out" ? tr("Withdraw") : !attest ? tr("Tick the box above to continue") : tr("Deposit")}
            </button>
          )}

          {e.status === "success" && (
            <Success kind="earn" />
          )}
        </div>
      )}
      {e.error && <p className="err" role="alert">{tr(e.error)}</p>}
    </section>
  );
}
