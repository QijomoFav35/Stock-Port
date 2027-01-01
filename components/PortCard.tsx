"use client";
import SignSteps from "@/components/SignSteps";
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import ReviewSheet from "@/components/ReviewSheet";
import PegChip from "@/components/PegChip";
import ShareButtons from "@/components/ShareButtons";
import { AssetArrow, AssetButton, AssetPanel, AssetQuick, AssetStack } from "@/components/AssetPanel";
import BasketSheet from "@/components/BasketSheet";
import Eligibility, { useEligible } from "@/components/Eligibility";
import GeoBlocked from "@/components/GeoBlocked";
import Link from "next/link";
import { usePortBundle } from "@/hooks/usePortBundle";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import { findBasket } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

const PRESETS = [5, 25, 100];

/** Buy a basket, or one stock when `stock` is set. `price` is that stock's reference price. */
export default function PortCard({ geoBlocked, basket, stock, price, halted, onPick }: { geoBlocked: boolean; basket: { id: string; name: string }; stock?: string; price?: number; /** Its issuer paused it. */ halted?: boolean; onPick?: (id: string) => void }) {
  const tr = useTr();
  const name = stock ?? basket.name;
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { port, confirm, cancel, plan, status, step, error, result, builderCodeConfigured } = usePortBundle(walletClient, address);
  // A link to a stock's buy box may name the dollars: ?side=buy&usd=100.
  const [amount, setAmount] = useState(() => {
    const usd = stock && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("usd") : null;
    return usd && /^\d{1,6}$/.test(usd) && +usd >= MIN_PORT_USDC && +usd <= MAX_PORT_USDC ? usd : "25";
  });
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  const wallet = useUsdcBalance(address, result);

  const n = Number(amount);
  const validAmount = n >= MIN_PORT_USDC && n <= MAX_PORT_USDC;
  const limit = !(n > 0) || validAmount ? undefined : n < MIN_PORT_USDC ? `Minimum is $${MIN_PORT_USDC}` : `Maximum is $${MAX_PORT_USDC}`;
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
        <Link href="/borrow" className="btn btn-ghost" style={{ marginTop: 14, width: "100%" }}>{tr("Borrow against it")}</Link>
        <Link href="/dashboard" className="btn btn-ghost" style={{ marginTop: 8, width: "100%" }}>{tr("View portfolio")}</Link>
      </section>
    );
  }

  const locked = busy || status === "review";
  return (
    <section id="port" className="card pad" aria-label={tr(`Buy ${name}`)}>
      <AssetPanel
        label="You pay"
        value={amount}
        onChange={setAmount}
        disabled={locked}
        quick={<AssetQuick dollars={PRESETS} onPick={(p) => setAmount(String(p))} disabled={locked} />}
        right={address && <>{tr.rich("Balance {0}", wallet === undefined ? "…" : usd(Number(wallet) / 1e6))}</>}
      >
        <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
      </AssetPanel>
      {/* With a wallet the button below says it. */}
      {!address && limit && (
        <p className="err" role="status">
          {tr(limit)}
        </p>
      )}
      <AssetArrow />
      <AssetPanel
        label="You receive"
        unit={stock && price ? undefined : "$"}
        value={!validAmount ? "" : stock && price ? (n / price).toLocaleString("en-US", { maximumSignificantDigits: 4 }) : n.toFixed(2)}
        foot={validAmount && stock && price ? usd(n) : undefined}
      >
        {stock ? <AssetButton symbol={stock} sub="Base" /> : <AssetButton symbol={name} sub={`${legs.length} stocks`} icon={<AssetStack symbols={legs} />} disabled={locked} onClick={onPick && (() => setSheet(true))} />}
      </AssetPanel>
      {sheet && onPick && <BasketSheet title="Buy" on={basket.id} onPick={onPick} onClose={() => setSheet(false)} />}
      <Eligibility ok={attest} onChange={setAttest} />
      {!builderCodeConfigured && (
        <p className="err" role="alert">{tr("Buying is paused right now.")}</p>
      )}

      <SignSteps step={busy ? step : undefined} />
      {!address ? (
        <div style={{ marginTop: 18 }}>
          <ConnectPrompt text="Connect your wallet to buy." />
        </div>
      ) : (
        <button
          type="button"
          aria-busy={busy || undefined}
          onClick={() => port(amount, { attestNonUS: attest, review: true, ...(stock ? { stock } : { basketId: basket.id }) }).catch(() => {})}
          disabled={halted || !attest || !validAmount || short || locked || !builderCodeConfigured}
          className="btn btn-blue ax-cta"
        >
          {busy
            ? (tr(step) ?? tr("Working…"))
            : halted
              ? tr("Halted by the issuer")
              : !(n > 0)
              ? tr("Enter an amount")
              : (tr(limit) ?? (short ? tr("Not enough USDC") : !attest ? tr("Tick the box above to continue") : tr("Review")))}
        </button>
      )}

      {error && (
        <p className="err" role="alert">
          {tr(error)}
        </p>
      )}
      {status === "review" && plan && (
        <ReviewSheet
          title={`Buy ${name}`}
          pay={[{ symbol: "USDC", amount: usd(Number(plan.totalUsdc)) }]}
          get={plan.buys.map((b) => ({ symbol: b.symbol, amount: usd(Number(b.usdc)), note: b.minOut ? `Min ${Number(b.minOut).toLocaleString("en-US", { maximumSignificantDigits: 4 })}` : undefined }))}
          cta="Confirm in wallet"
          onConfirm={confirm}
          onClose={cancel}
        >
          {plan.buys
            .filter((b) => b.peg && b.peg.status !== "healthy" && b.peg.status !== "unknown")
            .map((b) => (
              <div key={b.token} className="ax-row" style={{ fontSize: 14 }}>
                <span>{tr(b.symbol)}</span>
                <PegChip peg={b.peg} compact />
              </div>
            ))}
        </ReviewSheet>
      )}
    </section>
  );
}
