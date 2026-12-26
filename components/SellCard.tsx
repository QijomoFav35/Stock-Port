"use client";
import { AssetArrow, AssetButton, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, type Address } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { totalHeld } from "@/lib/basketVault";
import { useSell } from "@/hooks/useSell";
import { usdText } from "@/hooks/useRotate";
import ReviewSheet from "@/components/ReviewSheet";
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
  }, [address, basket, stocks, s.result, s.error]);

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
        <Success kind="sell" amount={Number(s.result.got ?? q.minUsdc) / 1e6} sub={s.result.got ? "It's in your wallet" : undefined} chips={[`${q.target.name} → USDC`]} />
        <div style={{ marginTop: 14, display: "grid", gap: 4, fontSize: 14 }}>
          <Link href="/dashboard">See your portfolio</Link>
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
        unit="$"
        foot={symbol && stocks[symbol]?.nav && estimate > 0 && !more && !none ? `${(estimate / stocks[symbol].nav!).toLocaleString("en-US", { maximumSignificantDigits: 4 })} ${symbol}` : undefined}
        right={address && <>Balance {usd(available)}</>}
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
      <AssetPanel label="You receive" value={available > 0 && !none && !more ? estimate.toFixed(2) : ""}>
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
              disabled={!attest || locked || !s.builderCodeConfigured || available <= 0 || more || none}
              className="btn btn-blue ax-cta"
            >
              {busy
                ? (s.step ?? "Working…")
                : available <= 0
                  ? `No ${name} to sell`
                  : none
                    ? "Enter an amount"
                    : more
                      ? `Not enough ${name}`
                      : !attest
                        ? "Tick the box above to continue"
                        : "Review"}
            </button>
          )}
      {s.status === "review" && s.quote && (
        <ReviewSheet
          title={`Sell ${s.quote.target.name}`}
          payLabel="You sell"
          pay={s.quote.sells.legs.map((l) => ({ symbol: l.symbol, amount: qty(l.amountIn, l.decimals), note: `Min ${usdText(l.minUsdc)}` }))}
          get={[{ symbol: "USDC", amount: usd(s.quote.navUsd) }]}
          rows={[["Minimum received", usd(Number(s.quote.minUsdc) / 1e6)]]}
          cta="Confirm in wallet"
          onConfirm={s.confirm}
          onClose={s.cancel}
        />
      )}
      {s.error && <p className="err" role="alert">{s.error}</p>}
    </section>
  );
}
