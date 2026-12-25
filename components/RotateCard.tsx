"use client";
import { AssetArrow, AssetButton, AssetPanel, AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import BasketSheet from "@/components/BasketSheet";
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, type Address } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import ShareButtons from "@/components/ShareButtons";
import { totalHeld } from "@/lib/basketVault";
import ReviewSheet from "@/components/ReviewSheet";
import { useRotate, usdText } from "@/hooks/useRotate";
import { BASKETS, type Basket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { MAX_PORT_USDC } from "@/lib/constants";
import type { StockInfo } from "@/components/BasketDesk";
import Success from "@/components/Success";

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
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const r = useRotate(walletClient, address);
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  const [toSheet, setToSheet] = useState(false);
  const [held, setHeld] = useState<Record<string, number>>({});
  const others = BASKETS.filter((b) => b.id !== to.id);
  const [fromId, setFromId] = useState(initialFrom && others.some((o) => o.id === initialFrom) ? initialFrom : (others[0]?.id ?? ""));

  // USD value of what the wallet holds per stock (balance × NAV), to show which baskets you can rotate out of.
  useEffect(() => {
    if (!address) return setHeld({});
    const list = Object.values(stocks).filter((s) => s.address);
    Promise.all(
      list.map((s) =>
        totalHeld(address, s.address as Address)
          .then((b) => [s.symbol, Number(formatUnits(b, s.decimals ?? 8)) * (s.nav ?? 0)] as const)
          .catch(() => [s.symbol, 0] as const),
      ),
    ).then((rows) => setHeld(Object.fromEntries(rows)));
  }, [address, stocks, r.result, r.error]);

  const value = useMemo(
    () => Object.fromEntries(BASKETS.map((b) => [b.id, b.legs.reduce((s, l) => s + (held[l.symbol] ?? 0), 0)])),
    [held],
  );
  // Default the source to the basket you hold the most of.
  useEffect(() => {
    if (initialFrom) return;
    const best = [...others].sort((a, b) => (value[b.id] ?? 0) - (value[a.id] ?? 0))[0];
    if (best && (value[best.id] ?? 0) > 0) setFromId(best.id);
  }, [value, to.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const from = BASKETS.find((b) => b.id === fromId) ?? others[0];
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
        <button onClick={r.reset} className="btn btn-ghost" style={{ marginTop: 16 }}>
          Rotate again
        </button>
      </section>
    );
  }

  return (
    <section className="card pad" aria-label={`Rotate into ${to.name}`}>
      <AssetPanel label="You sell" value={worth > 0 ? worth.toFixed(2) : ""} unit="$" right={address && <>Balance {usd(worth)}</>}>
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
                right={address ? usd(value[b.id] ?? 0) : undefined}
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
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to rotate." />
            </div>
          ) : (
            <button type="button" aria-busy={busy || undefined} onClick={() => from && r.rotate(from.id, to.id, attest)} disabled={!attest || busy || r.status === "review" || !from || !r.builderCodeConfigured || worth <= 0 || worth > MAX_PORT_USDC} className="btn btn-blue ax-cta">
              {busy ? (r.step ?? "Working…") : worth <= 0 ? `No ${from?.name ?? "basket"} to rotate` : worth > MAX_PORT_USDC ? `Maximum is $${MAX_PORT_USDC}` : !attest ? "Tick the box above to continue" : "Review"}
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
      {r.error && <p className="err" role="alert">{r.error}</p>}
    </section>
  );
}
