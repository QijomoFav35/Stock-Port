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
import { AAVE_SPOKE, MIN_HEALTH } from "@/lib/aave";
import { marketClosed } from "@/lib/marketClock";
import { basescanAddress } from "@/lib/txGuard";
import Term from "@/components/Term";
import { usd } from "@/lib/format";

const qty = (raw: bigint) => (Number(raw) / 1e8).toLocaleString("en-US", { maximumSignificantDigits: 6 });

function Box({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card pad" style={{ flex: "1 1 180px" }}>
      <div style={{ fontSize: 13, color: "var(--g60)" }}>
        <Term label={label} />
      </div>
      <div className="num" style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: "var(--g60)", marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

export default function MyLoan({ viewAs }: { viewAs?: Address } = {}) {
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
        <p className="muted" style={{ marginTop: 0 }}>
          Connect your wallet to see the stocks and USDC in it, money in Earn, Loan Guard and AutoPilot, any loan and its health, and to sell or cash out. Nothing is signed just by looking.
        </p>
        <div style={{ maxWidth: 320, margin: "16px auto 0" }}>
          <ConnectPrompt />
        </div>
      </div>
    );
  }
  if (b.loadError) return <p className="err" role="alert">Couldn&apos;t load your loan: {b.loadError}</p>;
  if (!b.acct || !b.rows) return <div className="card pad muted">Reading your loan…</div>;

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
  const graded = dropWithGuard ?? drop;
  const grade = graded === undefined ? undefined : graded >= 25 ? "Safe" : graded >= 12 ? "Watch" : "At risk";
  const tone = !hasLoan || a.health >= 1.6 ? "var(--lime)" : a.health >= MIN_HEALTH ? "var(--yellow)" : "var(--red)";

  if (!hasLoan && held.length === 0) {
    return (
      <div className="card pad">
        <p style={{ marginTop: 0 }}>No loans yet. Stocks in your wallet are listed above.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Link href="/baskets" className="btn btn-blue">
            Your first stock from $1 →
          </Link>
          <Link href="/borrow" className="btn btn-ghost">
            Borrow against stocks you hold
          </Link>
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
            <div className="eyebrow">Safety score</div>
            {grade && <span className="num" style={{ fontSize: 13, fontWeight: 600 }}>{grade}</span>}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            <span className="num disp" style={{ fontSize: "clamp(24px, 7vw, 32px)", lineHeight: 1 }}>
              −{drop.toFixed(1)}%
            </span>
            <span className="muted" style={{ fontSize: 14 }}>
              drop in all your collateral until liquidation
            </span>
          </div>
          {dropWithGuard !== undefined ? (
            <div className="num" style={{ fontSize: 14, marginTop: 8 }}>
              −{dropWithGuard.toFixed(1)}% once your Loan Guard repays (your health is under its trigger now)
            </div>
          ) : (
            <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              {armed
                ? "Loan Guard steps in when health falls under your trigger. A sudden gap at the open can skip past it, so this is the number to watch."
                : "Turn on Loan Guard to repay part of the loan before the gap."}
            </div>
          )}
        </div>
      )}

      <div className="card pad">
        <div className="eyebrow">Your collateral</div>
        <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
          {held.map((r) => {
            const cf = b.market?.factors[r.reserve.symbol] ?? r.reserve.collateralFactor;
            const liq = hasLoan && r.usingAsCollateral ? liquidationPrice(a, r, 0, 0, cf) : 0;
            return (
              <div key={r.reserve.symbol} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <div style={{ minWidth: "min(140px, 100%)" }}>
                  <div className="disp" style={{ fontSize: 17 }}>
                    {r.reserve.symbol}
                  </div>
                  <div className="num muted" style={{ fontSize: 13 }}>
                    {qty(r.supplied)} · {usd((Number(r.supplied) / 1e8) * r.price)}
                  </div>
                </div>
                <div className="num" style={{ fontSize: 13, color: "var(--g60)" }}>
                  {!r.usingAsCollateral
                    ? "Deposited, not used as collateral"
                    : liq > 0
                      ? `Liquidation if it falls below ${usd(liq)} (now ${usd(r.price)})`
                      : "Not at risk on its own"}
                </div>
                <Link href={`/borrow?stock=${r.reserve.symbol}`} className="btn btn-ghost btn-sm">
                  Manage
                </Link>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card pad">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div className="eyebrow">Loan Guard</div>
            <div style={{ marginTop: 6, fontWeight: 600 }}>
              {!g.deployed ? "Not available yet" : GUARD_STATUS_LABEL[gs]}
            </div>
            {configured && g.state && (
              <div className="num muted" style={{ fontSize: 13, marginTop: 4 }}>
                Reserve {usd(Number(g.state.reserve) / 1e6)} · repays under health {g.state.trigger.toFixed(2)}
                {g.state.weekendTrigger > 0 ? ` (weekends ${g.state.weekendTrigger.toFixed(2)})` : ""} back to {g.state.target.toFixed(2)}
              </div>
            )}
            {!armed && hasLoan && (
              <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                Nothing repays for you if the stock drops while you sleep.
              </div>
            )}
          </div>
          <Link href="/protect#guard" className={`btn btn-sm ${armed ? "btn-ghost" : "btn-blue"}`}>
            {armed ? "Change guard" : configured ? "Fix Loan Guard" : "Turn on Loan Guard"}
          </Link>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {/* One primary button per screen: while the loan is unguarded, turning on Loan Guard is the primary. */}
        <Link href="/borrow" className={`btn ${hasLoan && !armed ? "btn-ghost" : "btn-blue"}`}>
          Borrow more or repay
        </Link>
        <a href={basescanAddress(AAVE_SPOKE)} target="_blank" rel="noreferrer" className="btn btn-ghost">
          View on Basescan
        </a>
      </div>
    </div>
  );
}
