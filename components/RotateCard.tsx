"use client";
import SignSteps from "@/components/SignSteps";
import { AssetArrow, AssetButton, AssetPanel, AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import BasketSheet from "@/components/BasketSheet";
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import ShareButtons from "@/components/ShareButtons";
import ReviewSheet from "@/components/ReviewSheet";
import { useHeldUsd } from "@/hooks/useHeldUsd";
import { useRotate, usdText } from "@/hooks/useRotate";
import { BASKETS, type Basket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { MAX_PORT_USDC } from "@/lib/constants";
import type { StockInfo } from "@/components/BasketDesk";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

const qty = (raw: string, dec: number) => Number(formatUnits(BigInt(raw), dec)).toLocaleString("en-US", { maximumSignificantDigits: 4 });

/** Rotate out of one basket into the selected one, in one batch. */
export default function RotateCard({
  to,
  stocks,
  geoBlocked,
  initialFrom,
  onPick,
}: {
  initialFrom?: string;
  to: Basket;
  stocks: Record<string, StockInfo>;
  geoBlocked: boolean;
  onPick: (id: string) => void;
}) {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const r = useRotate(walletClient, address);
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  const [toSheet, setToSheet] = useState(false);
  const { held } = useHeldUsd(address, stocks, Object.values(stocks).map((x) => x.symbol), r.result ?? r.error);
  // Another wallet: a rotation priced for the last one is over.
  const { cancel } = r;
  useEffect(() => cancel(), [address, cancel]);
  const others = BASKETS.filter((b) => b.id !== to.id);
  const [fromId, setFromId] = useState(initialFrom);

  const value = useMemo(
    () => Object.fromEntries(BASKETS.map((b) => [b.id, b.legs.reduce((s, l) => s + (held?.[l.symbol] ?? 0), 0)])),
    [held],
  );
  // Your own choice stays. Until you make one: the basket you hold the most of.
  const most = [...others].sort((a, b) => (value[b.id] ?? 0) - (value[a.id] ?? 0))[0];
  const from = others.find((b) => b.id === fromId) ?? most;
  const worth = from ? (value[from.id] ?? 0) : 0;
  const names = (b?: Basket) => b?.legs.map((l) => l.symbol) ?? [];
  const busy = r.status === "quoting" || r.status === "confirming" || r.status === "pending";

  if (geoBlocked) {
    return (
      <GeoBlocked />
    );
  }

  if (r.status === "success" && r.result) {
    const q = r.result.quote;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <Success kind="rotate" basket={q.to.id} amount={Number(formatUnits(BigInt(q.usdcIn), 6))} title={`Now in ${q.to.name}`} sub={`Rotated out of ${q.from.name}`} />
        <ShareButtons hashes={r.result.txHashes} spent={Number(formatUnits(BigInt(q.usdcIn), 6))} basket={{ id: q.to.id, name: q.to.name }} from={{ id: q.from.id, name: q.from.name }} />
        <button onClick={r.reset} className="btn btn-ghost" style={{ marginTop: 16 }}>{tr("Rotate again")}</button>
      </section>
    );
  }

  return (
    <section className="card pad" aria-label={tr(`Rotate into ${to.name}`)}>
      <AssetPanel label="You sell" value={worth > 0 ? worth.toFixed(2) : ""} unit="$" right={address && <>{tr.rich("Balance {0}", held ? usd(worth) : "…")}</>}>
        <AssetButton symbol={from?.name ?? ""} sub={`${names(from).length} stocks`} icon={<AssetStack symbols={names(from)} />} disabled={busy || r.status === "review"} onClick={() => setSheet(true)} />
      </AssetPanel>
      <AssetArrow />
      <AssetPanel label="You receive" value={worth > 0 ? worth.toFixed(2) : ""} unit="$">
        <AssetButton symbol={to.name} sub={`${names(to).length} stocks`} icon={<AssetStack symbols={names(to)} />} disabled={busy || r.status === "review"} onClick={() => setToSheet(true)} />
      </AssetPanel>
      {toSheet && <BasketSheet title="Rotate into" on={to.id} onPick={onPick} onClose={() => setToSheet(false)} />}
      {sheet && (
        <AssetSheet title="Rotate out of" onClose={() => setSheet(false)}>
          <div className="ax-list" style={{ height: "auto" }}>
            {others.map((b) => (
              <AssetRow
                key={b.id}
                logo={<AssetStack symbols={names(b)} size={36} />}
                title={b.name}
                sub={`${b.legs.length} stocks`}
                right={held && usd(value[b.id] ?? 0)}
                on={b.id === from?.id}
                onClick={() => {
                  setFromId(b.id);
                  setSheet(false);
                }}
              />
            ))}
          </div>
        </AssetSheet>
      )}

          <Eligibility ok={attest} onChange={setAttest} />
          <SignSteps step={busy ? r.step : undefined} />
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to rotate." />
            </div>
          ) : (
            <button type="button" aria-busy={busy || undefined} onClick={() => from && r.rotate(from.id, to.id, attest)} disabled={!attest || busy || r.status === "review" || !from || !r.builderCodeConfigured || worth <= 0 || worth > MAX_PORT_USDC} className="btn btn-blue ax-cta">
              {busy ? (tr(r.step) ?? tr("Working…")) : !held ? tr("Loading…") : worth <= 0 ? tr(`No ${from?.name ?? "basket"} to rotate`) : worth > MAX_PORT_USDC ? tr(`Maximum is $${MAX_PORT_USDC}`) : !attest ? tr("Tick the box above to continue") : tr("Review")}
            </button>
          )}
      {r.status === "review" && r.quote && (
        <ReviewSheet
          title={`Rotate into ${r.quote.to.name}`}
          payLabel="You sell"
          pay={r.quote.sells.legs.map((l) => ({ symbol: l.symbol, amount: qty(l.amountIn, l.decimals), note: `Min ${usdText(l.minUsdc)}` }))}
          get={r.quote.buy.legs.map((l) => ({ symbol: l.symbol, amount: usdText(l.sellAmount) }))}
          cta="Confirm in wallet"
          onConfirm={r.confirm}
          onClose={r.cancel}
        />
      )}
      {r.error && <p className="err" role="alert">{tr(r.error)}</p>}
    </section>
  );
}
