"use client";
/** Dust Sweep: pick small balances, sell them for USDC and buy the basket in one bundle. */
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import ShareButtons from "@/components/ShareButtons";
import GeoBlocked from "@/components/GeoBlocked";
import { useDustSweep } from "@/hooks/useDustSweep";
import type { DustToken } from "@/lib/dust";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

const LIMITS = [1, 10, 100, 1000];
const MAX_TOKENS = 10;
const usd = (n: number) => (n < 0.01 ? "<$0.01" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`);

function TokenBadge({ t }: { t: DustToken }) {
  const tr = useTr();
  const [broken, setBroken] = useState(false);
  if (t.icon && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={t.icon} alt="" width={32} height={32} onError={() => setBroken(true)} style={{ borderRadius: 16, flex: "none" }} />;
  }
  return (
    <span aria-hidden style={{ width: 32, height: 32, borderRadius: 16, flex: "none", background: "var(--raised)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>
      {tr(t.symbol.slice(0, 3).toUpperCase())}
    </span>
  );
}

export default function SweepCard({ geoBlocked, basket }: { geoBlocked: boolean; basket: { id: string; name: string } }) {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { scan, review, sweep, cancel, status, step, error, tokens, hidden, enabled, legs, quote, result } = useDustSweep(walletClient, address);
  const [limit, setLimit] = useState(10);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [attest, setAttest] = useEligible();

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
      <GeoBlocked />
    );
  }

  if (result) {
    const spent = Number(result.quote.totalUsdc) / 1e6;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <Success kind="sweep" amount={spent} sub={`Leftovers turned into ${basket.name}`} />
        <ShareButtons hashes={result.txHashes} spent={spent} dust basket={basket} />
      </section>
    );
  }

  return (
    <section className="card pad">
      {!address ? (
        <div>
          <ConnectPrompt />
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label={tr("Dust under")} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {LIMITS.map((l) => (
              <button key={l} role="radio" aria-checked={limit === l} className={`amt ${limit === l ? "on" : ""}`} onClick={() => { setLimit(l); cancel(); }} disabled={busy}>{tr.rich("Under ${0}", l.toLocaleString("en-US"))}</button>
            ))}
          </div>

          <div style={{ marginTop: 16, display: "grid", gap: 2 }}>
            {status === "scanning" && <p className="muted" style={{ fontSize: 14 }}>{tr("Looking for dust…")}</p>}
            {tokens && under.length === 0 && status !== "scanning" && (
              <p className="muted" style={{ fontSize: 14 }}>{tr.rich("No dust under ${0} in this wallet.", limit.toLocaleString("en-US"))}</p>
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
                    <span style={{ display: "block", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tr(t.symbol)}</span>
                    {leg && (
                      <span style={{ display: "block", fontSize: 13, color: leg.status === "ok" ? "var(--g60)" : "var(--red, #c00)" }}>
                        {leg.status === "ok" ? tr(`Sells for ${usd(Number(leg.buyAmount) / 1e6)}`) : tr(`Skipped: ${leg.reason}`)}
                      </span>
                    )}
                  </span>
                  <span className="num" style={{ fontSize: 15 }}>{usd(t.usd)}</span>
                </label>
              );
            })}
            {hidden > 0 && <p style={{ fontSize: 13, color: "var(--g60)", marginTop: 6 }}>{tr.rich("Spam · hidden ({0})", hidden)}</p>}
            {under.length > MAX_TOKENS && <p style={{ fontSize: 13, color: "var(--g60)" }}>{tr.rich("Up to {0} tokens per sweep.", MAX_TOKENS)}</p>}
          </div>

          <div style={{ marginTop: 18, display: "grid", gap: 10, fontSize: 15, color: "var(--g60)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>{tr("Dust picked")}</span>
              <span className="num" style={{ color: "var(--ink)" }}>{tr.rich("{0} tokens · {1}", picked.length, usd(pickedUsd))}</span>
            </div>
            {quote && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span>{tr.rich("Into {0} (min)", basket.name)}</span>
                <span className="num" style={{ color: "var(--ink)" }}>{usd(Number(quote.totalUsdc) / 1e6)}</span>
              </div>
            )}
          </div>

          <Eligibility ok={attest} onChange={setAttest} />

          <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
            {!enabled ? (
              <p className="muted" style={{ textAlign: "center", fontSize: 14 }}>{tr("Dust Sweep is switching on soon.")}</p>
            ) : status === "review" && quote ? (
              <>
                <button className="btn btn-blue" style={{ width: "100%", minHeight: 58, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} onClick={() => sweep()}>{tr.rich("Sweep {0} tokens", quote.legs.filter((l) => l.status === "ok").length)}</button>
                <button className="btn btn-ghost" style={{ width: "100%", height: 48 }} onClick={cancel}>{tr("Change")}</button>
              </>
            ) : (
              <button
                aria-busy={busy || undefined}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 58, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                disabled={!attest || picked.length === 0 || busy}
                onClick={() => review(picked, basket.id)}
              >
                {busy ? tr(step) ?? tr("Working…") : !attest ? tr("Tick the box above to continue") : tr(`Review ${usd(pickedUsd)}`)}
              </button>
            )}
          </div>
        </>
      )}
      {error && <p className="err" role="alert">{tr(error)}</p>}
    </section>
  );
}
