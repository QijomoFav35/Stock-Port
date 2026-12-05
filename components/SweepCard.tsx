"use client";
/** Dust Sweep: pick small balances, sell them for USDC and buy the basket in one bundle. */
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import ShareButtons from "@/components/ShareButtons";
import Icon from "@/components/Icon";
import { useDustSweep } from "@/hooks/useDustSweep";
import type { DustToken } from "@/lib/dust";

const ATTEST_KEY = "sp_attest_non_us";
const LIMITS = [1, 10, 100, 1000];
const MAX_TOKENS = 10;
const usd = (n: number) => (n < 0.01 ? "<$0.01" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`);

function TokenBadge({ t }: { t: DustToken }) {
  const [broken, setBroken] = useState(false);
  if (t.icon && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={t.icon} alt="" width={32} height={32} onError={() => setBroken(true)} style={{ borderRadius: 16, flex: "none" }} />;
  }
  return (
    <span aria-hidden style={{ width: 32, height: 32, borderRadius: 16, flex: "none", background: "var(--raised)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>
      {t.symbol.slice(0, 3).toUpperCase()}
    </span>
  );
}

export default function SweepCard({ geoBlocked, basket }: { geoBlocked: boolean; basket: { id: string; name: string } }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { scan, review, sweep, cancel, status, step, error, tokens, hidden, enabled, legs, quote, result } = useDustSweep(walletClient, address);
  const [limit, setLimit] = useState(10);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [attest, setAttest] = useState(false);

  useEffect(() => {
    try {
      setAttest(localStorage.getItem(ATTEST_KEY) === "1");
    } catch {}
  }, []);
  useEffect(() => {
    if (address && !geoBlocked) scan();
  }, [address, geoBlocked, scan]);

  const under = useMemo(() => (tokens ?? []).filter((t) => t.usd < limit), [tokens, limit]);
  const picked = under.filter((t) => !off.has(t.token)).slice(0, MAX_TOKENS);
  const pickedUsd = picked.reduce((s, t) => s + t.usd, 0);
  const legBy = new Map((legs ?? []).map((l) => [l.token.toLowerCase(), l]));
  const busy = status === "scanning" || status === "quoting" || status === "confirming" || status === "pending";
  const locked = busy || status === "review";

  if (geoBlocked) {
    return (
      <section className="card pad" style={{ background: "var(--raised)" }}>
        <div className="eyebrow">Dust Sweep</div>
        <p style={{ marginTop: 12, fontWeight: 600 }}>Trading isn&apos;t available in your region.</p>
      </section>
    );
  }

  if (result) {
    const spent = Number(result.quote.totalUsdc) / 1e6;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <div style={{ width: 88, height: 88, borderRadius: 44, background: "var(--blue)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 0 10px rgba(0,0,255,.12)" }}>
          <Icon name="ph-check" size={40} />
        </div>
        <h3 className="disp" style={{ fontSize: "clamp(30px, 9vw, 40px)", margin: "24px 0 0" }}>Dust swept.</h3>
        <p className="muted" style={{ marginTop: 8 }}>
          {result.quote.legs.filter((l) => l.status === "ok").length} tokens swept into {basket.name}, ${spent.toFixed(2)} of stocks
          {result.mode === "batch" ? " in one batched tx." : ` in ${result.txHashes.length} txs.`}
        </p>
        <ShareButtons hashes={result.txHashes} spent={spent} dust basket={basket} />
        <div style={{ marginTop: 16, display: "grid", gap: 4, fontSize: 14 }}>
          {result.txHashes.map((h, i) => (
            <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ display: "inline-flex", gap: 4, justifyContent: "center", alignItems: "center" }}>
              View tx {result.txHashes.length > 1 ? i + 1 : ""} on Basescan <Icon name="ph-arrow-up-right" size={14} />
            </a>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="card pad">
      <div className="eyebrow">Dust Sweep into {basket.name}</div>
      <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
        Sweep small balances into the basket. Each token is sold for USDC, then the USDC buys {basket.name}.
      </p>

      {!address ? (
        <div style={{ marginTop: 16 }}>
          <ConnectPrompt />
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label="Dust under" style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            {LIMITS.map((l) => (
              <button key={l} role="radio" aria-checked={limit === l} className={`amt ${limit === l ? "on" : ""}`} onClick={() => { setLimit(l); cancel(); }} disabled={busy}>
                Under ${l.toLocaleString("en-US")}
              </button>
            ))}
          </div>

          <div style={{ marginTop: 16, display: "grid", gap: 2 }}>
            {status === "scanning" && <p className="muted" style={{ fontSize: 14 }}>Looking for dust…</p>}
            {tokens && under.length === 0 && status !== "scanning" && (
              <p className="muted" style={{ fontSize: 14 }}>No dust under ${limit.toLocaleString("en-US")} in this wallet.</p>
            )}
            {under.map((t) => {
              const isPicked = picked.some((p) => p.token === t.token);
              const leg = legBy.get(t.token.toLowerCase());
              return (
                <label key={t.token} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 52, cursor: locked ? "default" : "pointer", opacity: isPicked ? 1 : 0.55 }}>
                  <input
                    type="checkbox"
                    checked={isPicked}
                    disabled={locked || (!isPicked && picked.length >= MAX_TOKENS)}
                    onChange={(e) => {
                      const next = new Set(off);
                      if (e.target.checked) next.delete(t.token);
                      else next.add(t.token);
                      setOff(next);
                    }}
                    style={{ width: 20, height: 20, flex: "none" }}
                  />
                  <TokenBadge t={t} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.symbol}</span>
                    {leg && (
                      <span style={{ display: "block", fontSize: 13, color: leg.status === "ok" ? "var(--g60)" : "var(--red, #c00)" }}>
                        {leg.status === "ok" ? `Sells for ${usd(Number(leg.buyAmount) / 1e6)}` : `Skipped: ${leg.reason}`}
                      </span>
                    )}
                  </span>
                  <span className="num" style={{ fontSize: 15 }}>{usd(t.usd)}</span>
                </label>
              );
            })}
            {hidden > 0 && <p style={{ fontSize: 13, color: "var(--g60)", marginTop: 6 }}>Spam · hidden ({hidden})</p>}
            {under.length > MAX_TOKENS && <p style={{ fontSize: 13, color: "var(--g60)" }}>Up to {MAX_TOKENS} tokens per sweep.</p>}
          </div>

          <div style={{ marginTop: 18, display: "grid", gap: 10, fontSize: 15, color: "var(--g60)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Dust picked</span>
              <span className="num" style={{ color: "var(--ink)" }}>{picked.length} tokens · {usd(pickedUsd)}</span>
            </div>
            {quote && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span>Into {basket.name} (min)</span>
                <span className="num" style={{ color: "var(--ink)" }}>{usd(Number(quote.totalUsdc) / 1e6)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Max slippage</span>
              <span className="num" style={{ color: "var(--ink)" }}>3%</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Approvals</span>
              <span style={{ color: "var(--ink)" }}>Exact amounts, no infinite approval</span>
            </div>
          </div>

          <label style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 18, minHeight: 44, fontSize: 14, color: "var(--g80)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={attest}
              onChange={(e) => {
                setAttest(e.target.checked);
                try {
                  localStorage.setItem(ATTEST_KEY, e.target.checked ? "1" : "0");
                } catch {}
              }}
              style={{ width: 22, height: 22, flex: "none" }}
            />
            I confirm I&apos;m not a US person, not in the US and not in a restricted or sanctioned region.
          </label>

          <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
            {!enabled ? (
              <p className="muted" style={{ textAlign: "center", fontSize: 14 }}>Dust Sweep is switching on soon.</p>
            ) : status === "review" && quote ? (
              <>
                <button className="btn btn-blue" style={{ width: "100%", height: 58, fontSize: 17 }} onClick={() => sweep()}>
                  Sweep {quote.legs.filter((l) => l.status === "ok").length} tokens · one confirm
                </button>
                <button className="btn btn-ghost" style={{ width: "100%", height: 48 }} onClick={cancel}>
                  Change
                </button>
              </>
            ) : (
              <button
                aria-busy={busy || undefined}
                className="btn btn-blue"
                style={{ width: "100%", height: 58, fontSize: 17 }}
                disabled={!attest || picked.length === 0 || busy}
                onClick={() => review(picked, basket.id)}
              >
                {busy ? step ?? "Working…" : `Review sweep · ${usd(pickedUsd)}`}
              </button>
            )}
            {!attest && enabled && <div style={{ textAlign: "center", fontSize: 13, color: "var(--g60)" }}>Tick the box above to continue</div>}
          </div>
        </>
      )}
      {error && <p className="err" role="alert">{error}</p>}
    </section>
  );
}
