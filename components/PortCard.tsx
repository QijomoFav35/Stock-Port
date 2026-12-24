"use client";
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import ReviewPanel from "@/components/ReviewPanel";
import BatchHint from "@/components/BatchHint";
import SafetyNote from "@/components/SafetyNote";
import ShareButtons from "@/components/ShareButtons";
import { AssetArrow, AssetButton, AssetLines, AssetPanel, AssetQuick, AssetStack } from "@/components/AssetPanel";
import BasketSheet from "@/components/BasketSheet";
import Eligibility, { useEligible } from "@/components/Eligibility";
import GeoBlocked from "@/components/GeoBlocked";
import Link from "next/link";
import { usePortBundle } from "@/hooks/usePortBundle";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import { findBasket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import { privyFund } from "@/lib/privyBus";
import Success from "@/components/Success";

const PRESETS = [5, 25, 100];

/** Buy a basket, or one stock when `stock` is set. `price` is that stock's reference price. */
export default function PortCard({ geoBlocked, basket, stock, price, onPick }: { geoBlocked: boolean; basket: { id: string; name: string }; stock?: string; price?: number; onPick?: (id: string) => void }) {
  const name = stock ?? basket.name;
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { port, confirm, cancel, plan, status, step, error, result, builderCodeConfigured } = usePortBundle(walletClient, address);
  const [amount, setAmount] = useState("25");
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  const wallet = useUsdcBalance(address, result);

  const n = Number(amount);
  const validAmount = n >= MIN_PORT_USDC && n <= MAX_PORT_USDC;
  const busy = status === "quoting" || status === "signing" || status === "confirming" || status === "pending";

  const legs = findBasket(basket.id)?.legs.map((l) => l.symbol) ?? [];
  const short = wallet !== undefined && n > Number(wallet) / 1e6;

  if (geoBlocked) {
    return (
      <GeoBlocked />
    );
  }

  if (result) {
    const spent = Number(result.quote.totalUsdc) / 1e6;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        {stock ? <Success kind="buy" amount={spent} chips={[stock.replace(/c$/, "")]} /> : <Success kind="buy" basket={basket.id} amount={spent} />}
        <ShareButtons hashes={result.txHashes} spent={spent} basket={stock ? undefined : basket} />
        <Link href="/borrow" className="btn btn-ghost" style={{ marginTop: 14, width: "100%" }}>
          Borrow USDC against it, keep the stock →
        </Link>
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          It&apos;s in your wallet. <Link href="/dashboard">View your portfolio</Link> or{" "}
          <a href={stock ? `/stocks/${stock.toLowerCase()}?side=sell#trade` : `/baskets?basket=${basket.id}&mode=sell#trade`}>sell back to USDC</a> any time.
        </p>
      </section>
    );
  }

  const locked = busy || status === "review";
  return (
    <section id="port" className="card pad" aria-label={`Buy ${name}`}>
      <AssetPanel
        label="You pay"
        value={amount}
        onChange={setAmount}
        disabled={locked}
        quick={<AssetQuick dollars={PRESETS} onPick={(p) => setAmount(String(p))} disabled={locked} />}
        foot={n > 0 ? usd(n) : undefined}
        right={address && <>Balance {wallet === undefined ? "…" : usd(Number(wallet) / 1e6)}</>}
      >
        <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
      </AssetPanel>
      <AssetArrow />
      <AssetPanel
        label="You receive"
        value={!validAmount ? "" : stock && price ? (n / price).toLocaleString("en-US", { maximumSignificantDigits: 4 }) : usd(n)}
        foot={validAmount && stock && price ? `About ${usd(n)}` : undefined}
      >
        {stock ? <AssetButton symbol={stock} sub="Base" /> : <AssetButton symbol={name} sub={`${legs.length} stocks`} icon={<AssetStack symbols={legs} />} disabled={locked} onClick={onPick && (() => setSheet(true))} />}
      </AssetPanel>
      {sheet && onPick && <BasketSheet title="Buy" on={basket.id} onPick={onPick} onClose={() => setSheet(false)} />}
      <AssetLines
        rows={[
          ["Gas", "About $0.02"],
          ["Custody", "Your own wallet"],
        ]}
      />
      {address && (
        <p className="ax-note">
          No USDC on Base?{" "}
          <button type="button" className="linkish" onClick={() => privyFund({ address, amount: validAmount ? amount : "25" })}>
            Add USDC
          </button>{" "}
          or <Link href="/swap">swap and bridge</Link>
        </p>
      )}

      <Eligibility ok={attest} onChange={setAttest} />
      {!builderCodeConfigured && (
        <p className="err" role="alert">
          Buying is paused right now.
        </p>
      )}

      {!address ? (
        <div style={{ marginTop: 18 }}>
          <ConnectPrompt text="Connect your wallet to buy." />
        </div>
      ) : status === "review" && plan ? (
        <div style={{ marginTop: 16 }}>
          <ReviewPanel plan={plan} onConfirm={confirm} onCancel={cancel} />
          <BatchHint />
        </div>
      ) : (
        <button
          type="button"
          aria-busy={busy || undefined}
          onClick={() => port(amount, { attestNonUS: attest, review: true, ...(stock ? { stock } : { basketId: basket.id }) }).catch(() => {})}
          disabled={!attest || !validAmount || short || busy || !builderCodeConfigured}
          className="btn btn-blue ax-cta"
        >
          {busy
            ? (step ?? "Working…")
            : !(n > 0)
              ? "Enter an amount"
              : n < MIN_PORT_USDC
                ? `Minimum is $${MIN_PORT_USDC}`
                : n > MAX_PORT_USDC
                  ? `Maximum is $${MAX_PORT_USDC}`
                  : short
                    ? "Not enough USDC"
                    : !attest
                      ? "Tick the box above to continue"
                      : `Review buy of ${usd(n)}`}
        </button>
      )}

      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <SafetyNote />
    </section>
  );
}
