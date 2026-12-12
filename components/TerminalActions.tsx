"use client";
/**
 * Action cards in the terminal. Each runs the app's own trade hook (usePortBundle, useSell, useTokenSwap), so the
 * calls are built and checked exactly as on the Baskets and Dashboard pages (lib/txGuard.ts, wallet batching,
 * the basket vault, Permit2 sells). Nothing is sent before the user reviews it here and signs in their wallet.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { usePortBundle } from "@/hooks/usePortBundle";
import { useSell } from "@/hooks/useSell";
import { useTokenSwap } from "@/hooks/useTokenSwap";
import { basescanTx } from "@/lib/txGuard";
import ConnectButton from "@/components/ConnectButton";
import EligibilityText from "@/components/EligibilityText";
import type { TerminalAction } from "@/lib/terminalTools";

const ATTEST_KEY = "sp_attest_non_us";
const usd = (x: number) => "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function useAttest(): [boolean, (v: boolean) => void] {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    try {
      setOk(localStorage.getItem(ATTEST_KEY) === "1");
    } catch {}
  }, []);
  return [
    ok,
    (v) => {
      setOk(v);
      try {
        localStorage.setItem(ATTEST_KEY, v ? "1" : "0");
      } catch {}
    },
  ];
}

function Attest({ ok, set }: { ok: boolean; set: (v: boolean) => void }) {
  return (
    <label className="term-attest">
      <input type="checkbox" checked={ok} onChange={(e) => set(e.target.checked)} />
      <EligibilityText />
    </label>
  );
}

function Txs({ hashes }: { hashes: string[] }) {
  return (
    <div className="term-txs">
      {hashes.map((h, i) => (
        <a key={h} href={basescanTx(h)} target="_blank" rel="noreferrer">
          View tx{hashes.length > 1 ? ` ${i + 1}` : ""} on Basescan
        </a>
      ))}
    </div>
  );
}

function Shell({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="term-card">
      <div className="term-card-h">{title}</div>
      {sub && <div className="term-card-sub">{sub}</div>}
      {children}
    </div>
  );
}

function Btn({ busy, label, step, onClick, disabled }: { busy: boolean; label: string; step?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <>
      <button className="btn btn-blue term-btn" disabled={busy || disabled} aria-busy={busy || undefined} onClick={onClick}>
        {busy ? "Confirm in wallet…" : label}
      </button>
      {busy && step && (
        <div className="term-step" role="status">
          {step}
        </div>
      )}
    </>
  );
}

function BuyAction({ a }: { a: Extract<TerminalAction, { kind: "buy" }> }) {
  const { address } = useAccount();
  const { data: wc } = useWalletClient();
  const p = usePortBundle(wc, address);
  const [ok, setOk] = useAttest();
  const busy = ["quoting", "signing", "confirming", "pending"].includes(p.status);
  if (p.status === "success" && p.result) {
    return (
      <Shell title={`Bought ${a.name}`} sub={`${usd(a.usd)} in ${p.result.txHashes.length === 1 ? "one tx" : `${p.result.txHashes.length} txs`}.`}>
        <Txs hashes={p.result.txHashes} />
      </Shell>
    );
  }
  return (
    <Shell title={`Buy ${a.name}`} sub={`${usd(a.usd)} of USDC, split across the basket. Each swap must fill near the Chainlink price or it cancels.`}>
      {p.status === "review" && p.plan ? (
        <>
          <div className="term-rows">
            {p.plan.buys.map((b) => (
              <div key={b.symbol} className="term-row">
                <span>{b.symbol.replace(/c$/, "")}</span>
                <span className="num">${Number(b.usdc).toFixed(2)}</span>
              </div>
            ))}
          </div>
          <div className="term-actions">
            <button className="btn btn-blue term-btn" onClick={p.confirm}>
              Confirm
            </button>
            <button className="btn btn-ghost term-btn" onClick={p.cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : !address ? (
        <ConnectButton full />
      ) : (
        <>
          <Attest ok={ok} set={setOk} />
          <Btn
            busy={busy}
            step={p.step}
            label="Review"
            disabled={!ok}
            onClick={() => void p.port(String(a.usd), { attestNonUS: ok, basketId: a.basketId, review: true }).catch(() => {})}
          />
        </>
      )}
      {p.error && p.status === "error" && <p className="err term-err">{p.error}</p>}
    </Shell>
  );
}

function SellAction({ a }: { a: Extract<TerminalAction, { kind: "sell" }> }) {
  const { address } = useAccount();
  const { data: wc } = useWalletClient();
  const s = useSell(wc, address);
  const [ok, setOk] = useAttest();
  const busy = ["quoting", "confirming", "pending"].includes(s.status);
  const pct = a.pctBps === 10_000 ? "all" : `${a.pctBps / 100}%`;
  if (s.status === "success" && s.result) {
    return (
      <Shell title={`Sold ${pct} of ${a.name}`} sub={`At least ${usd(Number(formatUnits(BigInt(s.result.quote.minUsdc), 6)))} is now in your wallet.`}>
        <Txs hashes={s.result.txHashes} />
      </Shell>
    );
  }
  return (
    <Shell title={`Sell ${pct} of ${a.name}`} sub="For USDC, sent straight to your wallet.">
      {s.status === "review" && s.quote ? (
        <>
          <div className="term-rows">
            <div className="term-row">
              <span>You get at least</span>
              <span className="num">{usd(Number(formatUnits(BigInt(s.quote.minUsdc), 6)))}</span>
            </div>
            <div className="term-row">
              <span>Value at reference price</span>
              <span className="num">{usd(s.quote.navUsd)}</span>
            </div>
          </div>
          <div className="term-actions">
            <button className="btn btn-blue term-btn" onClick={s.confirm}>
              Confirm
            </button>
            <button className="btn btn-ghost term-btn" onClick={s.cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : !address ? (
        <ConnectButton full />
      ) : (
        <>
          <Attest ok={ok} set={setOk} />
          <Btn
            busy={busy}
            step={s.step}
            label="Review"
            disabled={!ok}
            onClick={() => void s.sell(a.basketId ? { basket: a.basketId } : { symbol: a.symbol! }, a.pctBps, ok)}
          />
        </>
      )}
      {s.error && s.status === "error" && <p className="err term-err">{s.error}</p>}
    </Shell>
  );
}

function SwapAction({ a }: { a: Extract<TerminalAction, { kind: "swap" }> }) {
  const { address } = useAccount();
  const { data: wc } = useWalletClient();
  const w = useTokenSwap(wc, address);
  const to = a.from === "ETH" ? "USDC" : "ETH";
  const dIn = a.from === "ETH" ? 18 : 6;
  const dOut = a.from === "ETH" ? 6 : 18;
  const busy = ["quoting", "confirming", "pending"].includes(w.status);
  if (w.status === "success") {
    return (
      <Shell title={`Swapped ${a.amount} ${a.from} to ${to}`}>
        <Txs hashes={w.hashes ?? []} />
      </Shell>
    );
  }
  return (
    <Shell title={`Swap ${a.amount} ${a.from} to ${to}`} sub="On Base, through 0x, with a minimum you get.">
      {w.status === "review" && w.quote ? (
        <>
          <div className="term-rows">
            <div className="term-row">
              <span>You get at least</span>
              <span className="num">
                {Number(formatUnits(BigInt(w.quote.minBuyAmount), dOut)).toLocaleString("en-US", { maximumFractionDigits: to === "ETH" ? 6 : 2 })} {to}
              </span>
            </div>
          </div>
          <div className="term-actions">
            <button className="btn btn-blue term-btn" onClick={() => void w.swap()}>
              Confirm
            </button>
            <button className="btn btn-ghost term-btn" onClick={w.cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : !address ? (
        <ConnectButton full />
      ) : (
        <Btn busy={busy} step={w.step} label="Get a price" onClick={() => void w.getQuote(a.from, parseUnits(a.amount, dIn))} />
      )}
      {w.error && w.status === "error" && <p className="err term-err">{w.error}</p>}
    </Shell>
  );
}

export default function TerminalAction({ a, onNavigate }: { a: TerminalAction; onNavigate: () => void }) {
  if (a.kind === "buy") return <BuyAction a={a} />;
  if (a.kind === "sell") return <SellAction a={a} />;
  if (a.kind === "swap") return <SwapAction a={a} />;
  return (
    <Shell title={a.label} sub={a.note}>
      <Link href={a.href} className="btn btn-blue term-btn" onClick={onNavigate}>
        Open
      </Link>
    </Shell>
  );
}
