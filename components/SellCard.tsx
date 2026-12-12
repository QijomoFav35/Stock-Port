"use client";
import EligibilityText from "@/components/EligibilityText";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { erc20Abi, formatUnits, type Address } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { publicClient } from "@/lib/publicClient";
import { marketClosed } from "@/lib/marketClock";
import { basescanAddress } from "@/lib/txGuard";
import { useSell } from "@/hooks/useSell";
import { usdText, spenderName } from "@/hooks/useRotate";
import type { Basket } from "@/lib/baskets";
import type { StockInfo } from "@/components/BasketDesk";

const ATTEST_KEY = "sp_attest_non_us";
const PRESETS = [2500, 5000, 7500, 10_000];
const qty = (raw: string, dec: number) => Number(formatUnits(BigInt(raw), dec)).toLocaleString("en-US", { maximumSignificantDigits: 4 });

const pill = (on: boolean) => ({
  background: on ? "var(--ink)" : "#fff",
  color: on ? "#fff" : "var(--ink)",
  border: "1px solid var(--line-hi)",
  boxShadow: "none",
});

/** Sell a basket, or one stock in it, back to USDC in your wallet. */
export default function SellCard({
  basket,
  stocks,
  geoBlocked,
  initialSymbol,
}: {
  basket: Basket;
  stocks: Record<string, StockInfo>;
  geoBlocked: boolean;
  initialSymbol?: string;
}) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const s = useSell(walletClient, address);
  const [attest, setAttest] = useState(false);
  const [held, setHeld] = useState<Record<string, number>>({});
  // "" = the whole basket, otherwise one stock symbol.
  const [symbol, setSymbol] = useState(initialSymbol && basket.legs.some((l) => l.symbol === initialSymbol) ? initialSymbol : "");
  const [pctBps, setPctBps] = useState(10_000);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    try {
      setAttest(localStorage.getItem(ATTEST_KEY) === "1");
    } catch {}
    setClosed(marketClosed(Date.now()));
  }, []);

  // USD value held per stock in this basket (balance × NAV).
  useEffect(() => {
    if (!address) return setHeld({});
    Promise.all(
      basket.legs.map((l) => {
        const st = stocks[l.symbol];
        if (!st?.address) return Promise.resolve([l.symbol, 0] as const);
        return publicClient
          .readContract({ address: st.address as Address, abi: erc20Abi, functionName: "balanceOf", args: [address] })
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

  if (geoBlocked) return <GeoBlocked />;

  if (s.status === "success" && s.result) {
    const q = s.result.quote;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <div className="eyebrow">Sold</div>
        <div className="disp" style={{ fontSize: "clamp(24px, 7vw, 32px)", marginTop: 10 }}>
          {q.target.name} → <em>USDC</em>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          At least {usdText(q.minUsdc)} is now in your wallet, in {s.result.mode === "batch" ? "one tx" : `${s.result.txHashes.length} txs`}.
        </p>
        <div style={{ marginTop: 14, display: "grid", gap: 4, fontSize: 14 }}>
          {s.result.txHashes.map((h, i) => (
            <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer">
              View tx {s.result!.txHashes.length > 1 ? i + 1 : ""} on Basescan
            </a>
          ))}
          <a href="/dashboard">See your portfolio</a>
        </div>
        <button onClick={s.reset} className="btn btn-ghost" style={{ marginTop: 16 }}>
          Sell more
        </button>
      </section>
    );
  }

  return (
    <section className="card pad">
      <div className="eyebrow">Sell to USDC</div>
      <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
        <label style={{ fontSize: 13, color: "var(--g60)" }}>What to sell</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => setSymbol("")} disabled={busy || s.status === "review"} className="btn btn-sm" style={pill(symbol === "")}>
            All of {basket.name}
            {address && <span className="num" style={{ opacity: 0.7, marginLeft: 6 }}>${total.toFixed(2)}</span>}
          </button>
          {basket.legs.map((l) => (
            <button key={l.symbol} onClick={() => setSymbol(l.symbol)} disabled={busy || s.status === "review"} className="btn btn-sm" style={pill(symbol === l.symbol)}>
              {l.symbol}
              {address && <span className="num" style={{ opacity: 0.7, marginLeft: 6 }}>${(held[l.symbol] ?? 0).toFixed(2)}</span>}
            </button>
          ))}
        </div>
        <label style={{ fontSize: 13, color: "var(--g60)", marginTop: 6 }}>How much</label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          {PRESETS.map((p) => (
            <button key={p} onClick={() => setPctBps(p)} disabled={busy || s.status === "review"} className="btn btn-sm" style={pill(pctBps === p)}>
              {p === 10_000 ? "Max" : `${p / 100}%`}
            </button>
          ))}
        </div>
        {address && (
          <p style={{ fontSize: 13, color: "var(--g60)", margin: 0 }}>
            About <span className="num">${estimate.toFixed(2)}</span> of {name} at today&apos;s reference price. The USDC lands in your own wallet.
          </p>
        )}
        {closed && (
          <p className="soft" style={{ fontSize: 13, margin: 0, padding: 12, borderRadius: 12 }}>
            US markets are closed. The reference price is frozen at Friday&apos;s close, and the pool price can drift from it, so a
            sale now may get a wider spread. You can sell now or wait for Monday&apos;s open.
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
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 16, fontSize: 14, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={attest}
              onChange={(e) => {
                setAttest(e.target.checked);
                try {
                  localStorage.setItem(ATTEST_KEY, e.target.checked ? "1" : "0");
                } catch {}
              }}
              style={{ marginTop: 3 }}
            />
            <EligibilityText />
          </label>
          <div style={{ marginTop: 14 }}>
            {!address ? (
              <ConnectPrompt />
            ) : (
              <button
                aria-busy={Boolean(busy) || undefined}
                onClick={() => s.sell(symbol ? { symbol } : { basket: basket.id }, pctBps, attest)}
                disabled={!attest || busy || !s.builderCodeConfigured || available <= 0}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {busy ? (s.step ?? "Working…") : `Sell ${pctBps === 10_000 ? "all" : `${pctBps / 100}%`} of ${name} for USDC`}
              </button>
            )}
            {address && available <= 0 && (
              <div style={{ textAlign: "center", fontSize: 13, color: "var(--g60)", marginTop: 8 }}>You don&apos;t hold any {name} yet.</div>
            )}
          </div>
        </>
      )}
      {s.error && <p className="err" role="alert">{s.error}</p>}
    </section>
  );
}
