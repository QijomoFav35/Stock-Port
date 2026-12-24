"use client";
import { AssetArrow, AssetButton, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, type Address } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { totalHeld } from "@/lib/basketVault";
import { marketClosed } from "@/lib/marketClock";
import { basescanAddress } from "@/lib/txGuard";
import { useSell } from "@/hooks/useSell";
import { usdText, spenderName } from "@/hooks/useRotate";
import { BASKETS, type Basket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import type { StockInfo } from "@/components/BasketDesk";
import Success from "@/components/Success";

const qty = (raw: string, dec: number) => Number(formatUnits(BigInt(raw), dec)).toLocaleString("en-US", { maximumSignificantDigits: 4 });

/** Sell a basket, or one stock in it, back to USDC in your wallet. */
export default function SellCard({
  basket,
  stocks,
  geoBlocked,
  initialSymbol,
  only = false,
  onPick,
}: {
  basket: Basket;
  stocks: Record<string, StockInfo>;
  geoBlocked: boolean;
  initialSymbol?: string;
  /** Stock pages: sell just `initialSymbol`, no picker. */
  only?: boolean;
  /** Trade: move to another basket. */
  onPick?: (id: string) => void;
}) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const s = useSell(walletClient, address);
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  /** Dollars as typed. The sale itself is a share of what you hold, so this turns into pctBps. */
  const [typed, setTyped] = useState<string>();
  const [held, setHeld] = useState<Record<string, number>>({});
  // "" = the whole basket, otherwise one stock symbol.
  const [symbol, setSymbol] = useState(initialSymbol && basket.legs.some((l) => l.symbol === initialSymbol) ? initialSymbol : "");
  const [pctBps, setPctBps] = useState(10_000);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    setClosed(marketClosed(Date.now()));
  }, []);

  // USD value held per stock in this basket (balance × NAV).
  useEffect(() => {
    if (!address) return setHeld({});
    Promise.all(
      basket.legs.map((l) => {
        const st = stocks[l.symbol];
        if (!st?.address) return Promise.resolve([l.symbol, 0] as const);
        return totalHeld(address, st.address as Address)
          .then((b) => [l.symbol, Number(formatUnits(b, st.decimals ?? 8)) * (st.nav ?? 0)] as const)
          .catch(() => [l.symbol, 0] as const);
      }),
    ).then((rows) => setHeld(Object.fromEntries(rows)));
  }, [address, basket, stocks, s.result]);

  const total = useMemo(() => basket.legs.reduce((sum, l) => sum + (held[l.symbol] ?? 0), 0), [basket, held]);
  const available = symbol ? (held[symbol] ?? 0) : total;
  const estimate = (available * pctBps) / 10_000;
  const busy = s.status === "quoting" || s.status === "confirming" || s.status === "pending";
  const name = symbol || basket.name;
  const locked = busy || s.status === "review";
  const legs = basket.legs.map((l) => l.symbol);
  const more = typed !== undefined && Number(typed) > available + 0.005;
  const none = typed !== undefined && !(Number(typed) > 0);
  const type = (v: string) => {
    setTyped(v);
    if (available > 0 && Number(v) > 0) setPctBps(Math.min(10_000, Math.max(1, Math.round((Number(v) / available) * 10_000))));
  };
  const part = (pct: number) => {
    setTyped(undefined);
    setPctBps(pct * 100);
  };
  const pick = (sym: string) => {
    setSymbol(sym);
    part(100);
    setSheet(false);
  };

  if (geoBlocked) return <GeoBlocked />;

  if (s.status === "success" && s.result) {
    const q = s.result.quote;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <Success kind="sell" amount={Number(q.minUsdc) / 1e6} chips={[`${q.target.name} → USDC`]} />
        <div style={{ marginTop: 14, display: "grid", gap: 4, fontSize: 14 }}>
          <a href="/dashboard">See your portfolio</a>
        </div>
        <button onClick={s.reset} className="btn btn-ghost" style={{ marginTop: 16 }}>
          Sell more
        </button>
      </section>
    );
  }

  return (
    <section className="card pad" aria-label={`Sell ${name}`}>
      <AssetPanel
        label="You sell"
        value={typed ?? (available > 0 ? estimate.toFixed(2) : "")}
        onChange={type}
        disabled={locked || available <= 0}
        quick={available > 0 && <AssetQuick onPick={part} disabled={locked} />}
        foot="In dollars"
        right={address && <>Holding {usd(available)}</>}
      >
        <AssetButton
          symbol={name}
          sub={symbol ? "Base" : `${legs.length} stocks`}
          icon={symbol ? undefined : <AssetStack symbols={legs} />}
          disabled={locked}
          onClick={only ? undefined : () => setSheet(true)}
        />
      </AssetPanel>
      <AssetArrow />
      <AssetPanel label="You receive" value={available > 0 && !none && !more ? estimate.toFixed(2) : ""} foot="About, at the reference price">
        <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
      </AssetPanel>
      {sheet && (
        <AssetSheet title="Sell" onClose={() => setSheet(false)}>
          <div className="ax-list">
            <AssetRow logo={<AssetStack symbols={legs} size={36} />} title={`All of ${basket.name}`} sub={`${legs.length} stocks`} right={address ? usd(total) : undefined} on={!symbol} onClick={() => pick("")} />
            {legs.map((l) => (
              <AssetRow key={l} logo={<AssetLogo symbol={l} size={36} />} title={l} sub={stocks[l]?.name} right={address ? usd(held[l] ?? 0) : undefined} on={symbol === l} onClick={() => pick(l)} />
            ))}
            {onPick &&
              BASKETS.filter((o) => o.id !== basket.id).map((o) => (
                <AssetRow
                  key={o.id}
                  logo={<AssetStack symbols={o.legs.map((l) => l.symbol)} size={36} />}
                  title={o.name}
                  sub={`${o.legs.length} stocks`}
                  onClick={() => {
                    onPick(o.id);
                    setSheet(false);
                  }}
                />
              ))}
          </div>
        </AssetSheet>
      )}
      <div>
        {closed && (
          <p className="ax-note">
            US markets are closed. The reference price is frozen at the last close, and the pool price can drift from it, so a
            sale now may get a wider spread. You can sell now or wait for the next open.
          </p>
        )}
      </div>

      {s.status === "review" && s.quote ? (
        <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Review sale</div>
          {s.quote.sells.legs.map((l) => (
            <div key={l.token} className="rule" style={{ fontSize: 14 }}>
              <span>
                {qty(l.amountIn, l.decimals)} {l.symbol}
              </span>
              <span className="num">min {usdText(l.minUsdc)}</span>
            </div>
          ))}
          <div className="rule" style={{ fontSize: 14 }}>
            <span>Value at reference price (NAV)</span>
            <span className="num">${s.quote.navUsd.toFixed(2)}</span>
          </div>
          <div className="rule" style={{ fontSize: 14, fontWeight: 600 }}>
            <span>You get at least</span>
            <span className="num">{usdText(s.quote.minUsdc)}</span>
          </div>
          <div style={{ fontSize: 13, color: "var(--g60)", marginTop: 10 }}>
            The minimum is the reference price minus {s.quote.slippageBps / 100}%. If the pool pays less, the sale reverts and nothing
            moves. Anything above the minimum is yours too. Approvals are exact, for the amount sold, to{" "}
            {[...new Set(s.quote.sells.approvals.map((a) => a.spender))].map((sp, i) => (
              <span key={sp}>
                {i > 0 && ", "}
                <a href={basescanAddress(sp)} target="_blank" rel="noreferrer">
                  {spenderName(sp)}
                </a>
              </span>
            ))}
            .
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={s.cancel} className="btn btn-ghost" style={{ flex: 1 }}>
              Cancel
            </button>
            <button onClick={s.confirm} className="btn btn-blue" style={{ flex: 2 }}>
              Confirm in wallet
            </button>
          </div>
        </div>
      ) : (
        <>
          <Eligibility ok={attest} onChange={setAttest} />
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to sell." />
            </div>
          ) : (
            <button
              type="button"
              aria-busy={busy || undefined}
              onClick={() => s.sell(symbol ? { symbol } : { basket: basket.id }, pctBps, attest)}
              disabled={!attest || busy || !s.builderCodeConfigured || available <= 0 || more || none}
              className="btn btn-blue ax-cta"
            >
              {busy
                ? (s.step ?? "Working…")
                : available <= 0
                  ? `You don't hold any ${name}`
                  : none
                    ? "Enter an amount"
                    : more
                      ? `Not enough ${name}`
                      : !attest
                        ? "Tick the box above to continue"
                        : `Review sale of ${usd(estimate)}`}
            </button>
          )}
        </>
      )}
      {s.error && <p className="err" role="alert">{s.error}</p>}
    </section>
  );
}
