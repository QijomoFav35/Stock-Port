"use client";
/**
 * "My loan": everything about the connected wallet's Aave V4 stock loan in one place.
 * Read-only. Every action links to the Borrow page, where it is reviewed and signed.
 */
import Link from "next/link";
import type { Address } from "viem";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import MarketClock from "@/components/MarketClock";
import { useBorrow, liquidationPrice } from "@/hooks/useBorrow";
import { useLoanGuard, guardStatus, GUARD_STATUS_LABEL } from "@/hooks/useLoanGuard";
import { AAVE_SPOKE, MIN_HEALTH, SAFE_HEALTH, healthGrade } from "@/lib/aave";
import { marketClosed } from "@/lib/marketClock";
import { basescanAddress } from "@/lib/txGuard";
import { Bone, BoneBox } from "@/components/Skeleton";
import Term from "@/components/Term";
import { usd } from "@/lib/format";
import { useTr } from "@/components/LangProvider";

const qty = (raw: bigint) => (Number(raw) / 1e8).toLocaleString("en-US", { maximumSignificantDigits: 6 });

function Box({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const tr = useTr();
  return (
    <div className="card pad" style={{ flex: "1 1 180px" }}>
      <div style={{ fontSize: 13, color: "var(--g60)" }}>
        <Term label={label} />
      </div>
      <div className="num" style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
        {tr(value)}
      </div>
      {sub && <div style={{ fontSize: 12, color: "var(--g60)", marginTop: 4 }}>{tr(sub)}</div>}
    </div>
  );
}

export default function MyLoan({ viewAs }: { viewAs?: Address } = {}) {
  const tr = useTr();
  const { address: connected } = useAccount();
  const { data: connectedClient } = useWalletClient();
  // Looking up another wallet: read its loan, never hand it a signer.
  const address = viewAs ?? connected;
  const walletClient = viewAs ? undefined : connectedClient;
  const b = useBorrow(walletClient, address);
  const g = useLoanGuard(walletClient, address);

  if (!address) {
    return (
      <div className="card pad" style={{ textAlign: "center" }}>
        <ConnectPrompt text="Connect your wallet to see your positions." />
      </div>
    );
  }
  if (b.loadError) return <p className="err" role="alert">{tr.rich("Couldn't load your loan: {0}", b.loadError)}</p>;
  if (!b.acct || !b.rows) {
    return (
      <BoneBox label="Reading your loan…">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {[0, 1, 2].map((k) => (
            <div key={k} className="card pad bone-name" style={{ flex: "1 1 180px" }}>
              <Bone w={90} h={13} />
              <Bone w={120} h={24} />
              <Bone w={110} h={12} />
            </div>
          ))}
        </div>
      </BoneBox>
    );
  }

  const a = b.acct;
  const held = b.rows.filter((r) => r.supplied > 0n);
  const hasLoan = a.debtUsd > 0.005;
  const drop = hasLoan && Number.isFinite(a.health) && a.health > 1 ? (1 - 1 / a.health) * 100 : undefined;
  const gs = guardStatus(g.state);
  const armed = gs === "armed" || gs === "acting";
  const configured = gs !== "off";
  // Same rule as lib/loanSafety.ts: a gap at the open can jump past any trigger, so the guard only widens
  // the buffer when health is already under the trigger that applies now, and only up to the target.
  const reserveUsd = armed && g.state ? Number(g.state.reserve) / 1e6 : 0;
  const activeTrigger = g.state ? (marketClosed(Date.now()) && g.state.weekendTrigger > 0 ? g.state.weekendTrigger : g.state.trigger) : 0;
  let healthWithGuard: number | undefined;
  if (reserveUsd > 0 && hasLoan && a.health < activeTrigger && g.state) {
    const full = (a.health * a.debtUsd) / (a.debtUsd - Math.min(reserveUsd, a.debtUsd * 0.99));
    healthWithGuard = Math.max(a.health, Math.min(full, g.state.target));
  }
  const dropWithGuard = healthWithGuard && healthWithGuard > 1 ? (1 - 1 / healthWithGuard) * 100 : undefined;
  const grade = drop === undefined ? undefined : healthGrade(healthWithGuard ?? a.health);
  const tone = !hasLoan || a.health >= SAFE_HEALTH ? "var(--lime)" : a.health >= MIN_HEALTH ? "var(--yellow)" : "var(--red)";

  if (!hasLoan && held.length === 0) {
    return (
      <div className="card pad">
        <p style={{ marginTop: 0 }}>{tr("No loans yet. Stocks in your wallet are listed above.")}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Link href="/baskets" className="btn btn-blue">{tr("Your first stock from $1 →")}</Link>
          <Link href="/borrow" className="btn btn-ghost">{tr("Borrow against stocks you hold")}</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <MarketClock />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <Box label="You owe" value={usd(a.debtUsd)} sub="USDC, grows with interest" />
        <Box label="Collateral" value={usd(a.collateralUsd)} />
        <Box label="Health factor" value={hasLoan ? a.health.toFixed(2) : "No loan"} sub="Liquidation at 1.00" />
      </div>

      {drop !== undefined && (
        <div className="card pad" style={{ borderLeft: `4px solid ${tone}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div className="eyebrow">{tr("Safety score")}</div>
            {grade && <span className="num" style={{ fontSize: 13, fontWeight: 600 }}>{tr(grade)}</span>}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            <span className="num disp" style={{ fontSize: "clamp(24px, 7vw, 32px)", lineHeight: 1 }}>
              −{drop.toFixed(1)}%
            </span>
            <span className="muted" style={{ fontSize: 14 }}>{tr("drop in all your collateral until liquidation")}</span>
          </div>
          {dropWithGuard !== undefined ? (
            <div className="num" style={{ fontSize: 14, marginTop: 8 }}>{tr.rich("−{0}% once your Loan Guard repays (your health is under its trigger now)", dropWithGuard.toFixed(1))}</div>
          ) : (
            <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              {armed
                ? tr("Loan Guard steps in when health falls under your trigger. A sudden gap at the open can skip past it, so this is the number to watch.")
                : tr("Turn on Loan Guard to repay part of the loan before the gap.")}
            </div>
          )}
        </div>
      )}

      <div className="card pad">
        <div className="eyebrow">{tr("Your collateral")}</div>
        <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
          {held.map((r) => {
            const cf = b.market?.factors[r.reserve.symbol] ?? r.reserve.collateralFactor;
            const liq = hasLoan && r.usingAsCollateral ? liquidationPrice(a, r, 0, 0, cf) : 0;
            return (
              <div key={r.reserve.symbol} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <div style={{ minWidth: "min(140px, 100%)" }}>
                  <div className="disp" style={{ fontSize: 17 }}>
                    {tr(r.reserve.symbol)}
                  </div>
                  <div className="num muted" style={{ fontSize: 13 }}>
                    {tr(qty(r.supplied))} · {usd((Number(r.supplied) / 1e8) * r.price)}
                  </div>
                </div>
                <div className="num" style={{ fontSize: 13, color: "var(--g60)" }}>
                  {!r.usingAsCollateral
                    ? tr("Deposited, not used as collateral")
                    : liq > 0
                      ? tr(`Liquidation if it falls below ${usd(liq)} (now ${usd(r.price)})`)
                      : tr("Not at risk on its own")}
                </div>
                <Link href={`/borrow?stock=${r.reserve.symbol}`} className="btn btn-ghost btn-sm">{tr("Manage")}</Link>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card pad">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div className="eyebrow">{tr("Loan Guard")}</div>
            <div style={{ marginTop: 6, fontWeight: 600 }}>
              {!g.deployed ? tr("Not available yet") : tr(GUARD_STATUS_LABEL[gs])}
            </div>
            {configured && g.state && (
              <div className="num muted" style={{ fontSize: 13, marginTop: 4 }}>{tr.rich("Reserve {0} · repays under health {1}{2} back to {3}", usd(Number(g.state.reserve) / 1e6), g.state.trigger.toFixed(2), g.state.weekendTrigger > 0 ? ` (weekends ${g.state.weekendTrigger.toFixed(2)})` : "", g.state.target.toFixed(2))}</div>
            )}
            {!armed && hasLoan && (
              <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{tr("Nothing repays for you if the stock drops while you sleep.")}</div>
            )}
          </div>
          <Link href="/protect#guard" className={`btn btn-sm ${armed ? "btn-ghost" : "btn-blue"}`}>
            {armed ? tr("Change guard") : configured ? tr("Fix Loan Guard") : tr("Turn on Loan Guard")}
          </Link>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {/* One primary button per screen: while the loan is unguarded, turning on Loan Guard is the primary. */}
        <Link href="/borrow" className={`btn ${hasLoan && !armed ? "btn-ghost" : "btn-blue"}`}>{tr("Borrow more or repay")}</Link>
        <a href={basescanAddress(AAVE_SPOKE)} target="_blank" rel="noreferrer" className="btn btn-ghost">{tr("View on Basescan")}</a>
      </div>
    </div>
  );
}
