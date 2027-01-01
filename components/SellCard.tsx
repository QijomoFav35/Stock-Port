"use client";
import SignSteps from "@/components/SignSteps";
import { AssetArrow, AssetButton, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { useHeldUsd } from "@/hooks/useHeldUsd";
import { useSell } from "@/hooks/useSell";
import { usdText } from "@/hooks/useRotate";
import ReviewSheet from "@/components/ReviewSheet";
import { BASKETS, type Basket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { shareFor } from "@/lib/sellShare";
import type { StockInfo } from "@/components/BasketDesk";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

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
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const s = useSell(walletClient, address);
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  /** Dollars as typed. They decide: the share to sell is worked out from the balance when the sale is priced. */
  const [typed, setTyped] = useState<string>();
  // "" = the whole basket, otherwise one stock symbol.
  const [symbol, setSymbol] = useState(initialSymbol && basket.legs.some((l) => l.symbol === initialSymbol) ? initialSymbol : "");
  /** The button used last, in percent. Counts while nothing is typed. */
  const [pct, setPct] = useState(100);
  const { held, read } = useHeldUsd(address, stocks, basket.legs.map((l) => l.symbol), s.result ?? s.error);
  // Another wallet: a sale priced for the last one is over.
  const { cancel } = s;
  useEffect(() => cancel(), [address, cancel]);

  const worth = (h: Record<string, number>, sym: string) => (sym ? (h[sym] ?? 0) : basket.legs.reduce((sum, l) => sum + (h[l.symbol] ?? 0), 0));
  const total = worth(held ?? {}, "");
  const available = worth(held ?? {}, symbol);
  const loading = !!address && !held;
  const estimate = typed === undefined ? (available * pct) / 100 : Number(typed);
  const busy = s.status === "quoting" || s.status === "confirming" || s.status === "pending";
  const name = symbol || basket.name;
  const locked = busy || s.status === "review";
  const legs = basket.legs.map((l) => l.symbol);
  const more = typed !== undefined && Number(typed) > available + 0.005;
  const none = typed !== undefined && !(Number(typed) > 0);
  /** Typed dollars against the balance right now, not the one that was on screen while typing. */
  const share = async () => {
    const now = worth(await read(), symbol);
    const bps = shareFor(Number(typed), now);
    if (!bps) throw new Error(`Not enough ${name}. You have ${usd(now)}.`);
    return bps;
  };
  const part = (n: number) => {
    setTyped(undefined);
    setPct(n);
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
          <Link href="/dashboard">{tr("See your portfolio")}</Link>
        </div>
        <button onClick={s.reset} className="btn btn-ghost" style={{ marginTop: 16 }}>{tr("Sell more")}</button>
      </section>
    );
  }

  return (
    <section className="card pad" aria-label={tr(`Sell ${name}`)}>
      <AssetPanel
        label="You sell"
        value={typed ?? (available > 0 ? estimate.toFixed(2) : "")}
        onChange={setTyped}
        disabled={locked || available <= 0}
        quick={available > 0 && <AssetQuick onPick={part} disabled={locked} />}
        unit="$"
        foot={symbol && stocks[symbol]?.nav && estimate > 0 && !more && !none ? `${(estimate / stocks[symbol].nav!).toLocaleString("en-US", { maximumSignificantDigits: 4 })} ${symbol}` : undefined}
        right={address && <>{tr.rich("Balance {0}", loading ? "…" : usd(available))}</>}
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
            <AssetRow logo={<AssetStack symbols={legs} size={36} />} title={`All of ${basket.name}`} sub={`${legs.length} stocks`} right={held && usd(total)} on={!symbol} onClick={() => pick("")} />
            {legs.map((l) => (
              <AssetRow key={l} logo={<AssetLogo symbol={l} size={36} />} title={l} sub={stocks[l]?.name} right={held && usd(held[l] ?? 0)} on={symbol === l} onClick={() => pick(l)} />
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
          <SignSteps step={busy ? s.step : undefined} />
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to sell." />
            </div>
          ) : (
            <button
              type="button"
              aria-busy={busy || undefined}
              onClick={() => s.sell(symbol ? { symbol } : { basket: basket.id }, typed === undefined ? pct * 100 : share, attest)}
              disabled={!attest || locked || !s.builderCodeConfigured || available <= 0 || more || none}
              className="btn btn-blue ax-cta"
            >
              {busy
                ? (tr(s.step) ?? tr("Working…"))
                : loading
                  ? tr("Loading…")
                : available <= 0
                  ? tr(`No ${name} to sell`)
                  : none
                    ? tr("Enter an amount")
                    : more
                      ? tr(`Not enough ${name}`)
                      : !attest
                        ? tr("Tick the box above to continue")
                        : tr("Review")}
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
      {s.error && <p className="err" role="alert">{tr(s.error)}</p>}
    </section>
  );
}
