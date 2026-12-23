"use client";
import { marketClosed } from "@/lib/marketClock";
import Link from "next/link";
import GeoBlocked from "@/components/GeoBlocked";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import VaultBorrowNote from "@/components/VaultBorrowNote";
import { useAccount, useWalletClient } from "wagmi";
import BatchHint, { useAtomic } from "@/components/BatchHint";
import { formatUnits, parseUnits } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useBorrow, healthAfter, liquidationPrice, safeBorrowUsd, type StockRow } from "@/hooks/useBorrow";
import { MIN_HEALTH, WEEKEND_MIN_HEALTH, minHealthNow } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { STOCK_LOOP } from "@/lib/stockLoop";

/** Share of a new loan parked in Loan Guard when the one-click option is on. */
const GUARD_SHARE_BPS = 1500n;
import { FEE_WALLET, LEVERAGE_FEE_BPS, MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import { useT } from "@/components/LangProvider";
import Term from "@/components/Term";
import { usd as usdN } from "@/lib/format";
import Success from "@/components/Success";

const ATTEST_KEY = "sp_attest_non_us";
const big = (n: number) => "$" + (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : n.toFixed(0));
const qty = (raw: bigint) => Number(formatUnits(raw, 8)).toLocaleString("en-US", { maximumSignificantDigits: 5 });
const pct = (x?: number) => (x !== undefined && Number.isFinite(x) ? (x * 100).toFixed(2) + "%" : "n/a");
const parse = (v: string, d: number) => {
  try {
    return v.trim() ? parseUnits(v.trim(), d) : 0n;
  } catch {
    return -1n;
  }
};

const BUY_SLIPPAGE_BPS = 100;
const BIG7 = ["AAPLc", "MSFTc", "GOOGLc", "AMZNc", "METAc", "NVDAc", "TSLAc"];

function AttestBox({ attest, setAttest }: { attest: boolean; setAttest: (v: boolean) => void }) {
  const t = useT();
  return (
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
      <span>
        {t("borrow.attest")}{" "}
        <Link href="/terms" target="_blank" onClick={(e) => e.stopPropagation()}>
          Terms
        </Link>
      </span>
    </label>
  );
}

function Result({ b }: { b: { status: string; hashes: string[]; error?: string } }) {
  return (
    <>
      {b.status === "success" && <Success kind="borrow" />}
      {/* A multi-step action that stopped halfway keeps its links, so you can see what went through. */}
      {b.status !== "success" && b.hashes.length > 0 && (
        <div style={{ marginTop: 12, fontSize: 14 }}>
          Sent so far:{" "}
          {b.hashes.map((h) => (
            <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>
              View tx
            </a>
          ))}
        </div>
      )}
      {b.error && <p className="err" role="alert">{b.error}</p>}
    </>
  );
}

function HealthBar({ h }: { h: number }) {
  const t = useT();
  const label = t(!Number.isFinite(h) ? "borrow.noLoan" : h >= 1.6 ? "borrow.safe" : h >= MIN_HEALTH ? "borrow.watch" : "borrow.atRisk");
  const color = !Number.isFinite(h) || h >= 1.6 ? "#B6F569" : h >= MIN_HEALTH ? "#FFD12F" : "#FC401F";
  const fill = !Number.isFinite(h) ? 100 : Math.max(4, Math.min(100, (h - 1) * 100));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--g60)" }}>
        <span>{t("borrow.healthAfter")}</span>
        <span className="num" style={{ color: "var(--ink)", fontWeight: 600 }}>
          {Number.isFinite(h) ? h.toFixed(2) : "∞"} · {label}
        </span>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: "var(--raised)", marginTop: 6, overflow: "hidden" }}>
        <div style={{ width: `${fill}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}

/** Worst case first: how far the stock can fall before Aave liquidates, shown big before you borrow. */
function WorstCase({ dropPct, line }: { dropPct: number; line: ReactNode }) {
  const t = useT();
  const tone = dropPct >= 30 ? "var(--lime)" : dropPct >= 20 ? "var(--yellow)" : "var(--red)";
  return (
    <div style={{ border: "1px solid var(--line)", borderLeft: `4px solid ${tone}`, borderRadius: 14, padding: "14px 16px" }}>
      <div className="eyebrow">{t("worst.title")}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
        <span className="num disp" style={{ fontSize: "clamp(24px, 7vw, 32px)", lineHeight: 1 }}>
          −{dropPct.toFixed(1)}%
        </span>
        <span style={{ fontSize: 14, color: "var(--g60)" }}>{t("worst.drop")}</span>
      </div>
      <p style={{ fontSize: 13, color: "var(--g60)", margin: "8px 0 0" }}>
        {line} {t("worst.tail")} <a href="/protect#guard">{t("worst.guard")}</a>
      </p>
    </div>
  );
}

/** Borrow USDC against a tokenized stock on Aave V4, without selling it. */
export default function BorrowCard({ geoBlocked, initial = "NVDAc", mode }: { geoBlocked: boolean; initial?: string; mode?: "lev" }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const b = useBorrow(walletClient, address);
  const t = useT();
  const [sym, setSym] = useState(initial);
  const [dep, setDep] = useState("");
  const [amt, setAmt] = useState("");
  const [attest, setAttest] = useState(false);
  // One-click Loan Guard: park this share of the loan in your own Loan Guard reserve, in the same confirmation.
  const [guardOn, setGuardOn] = useState(true);
  // Wallets that confirm one by one: Loan Guard is opt-in, so the loan itself stays a short flow.
  const atomic = useAtomic();
  useEffect(() => {
    if (atomic === false) setGuardOn(false);
  }, [atomic]);
  const [src, setSrc] = useState<"hold" | "buy" | "lev" | "repay">(mode ?? "hold");
  const [margin, setMargin] = useState("");
  const [lev, setLev] = useState<15000 | 20000>(20000);
  const [basket, setBasket] = useState(false);
  const [spend, setSpend] = useState("");

  useEffect(() => {
    try {
      setAttest(localStorage.getItem(ATTEST_KEY) === "1");
    } catch {}
  }, []);

  const row: StockRow | undefined = b.rows?.find((r) => r.reserve.symbol === sym);
  const depRaw = parse(dep, 8);
  const amtRaw = parse(amt, 6);
  const busy = b.status === "confirming" || b.status === "pending";
  // The Repay tab only exists while there is a loan or a deposit; once it is all paid back, go back to Borrow.
  const hasPosition = !!b.acct && (b.acct.debtRaw > 0n || (b.rows ?? []).some((r) => r.supplied > 0n));
  useEffect(() => {
    if (src === "repay" && b.acct && !hasPosition && !busy) setSrc("hold");
  }, [src, hasPosition, b.acct, busy]);
  // Which button started the running flow, so only that one shows the step text.
  const [closing, setClosing] = useState(false);
  const cf = row ? b.market?.factors[row.reserve.symbol] ?? row.reserve.collateralFactor : 0;

  const preview = useMemo(() => {
    if (!row || !b.acct || depRaw < 0n || amtRaw < 0n) return undefined;
    const addQty = Number(depRaw) / 1e8;
    const idle = row.usingAsCollateral ? 0 : (Number(row.supplied) / 1e8) * row.price;
    const addColl = addQty * row.price + idle;
    const addDebt = Number(amtRaw) / 1e6;
    const room = Math.min(safeBorrowUsd(b.acct, addColl, cf), b.market?.usdcAvailable ?? 0);
    return {
      h: healthAfter(b.acct, addColl, cf, addDebt),
      liq: liquidationPrice(b.acct, row, addQty, addDebt, cf),
      room,
      debtAfter: b.acct.debtUsd + addDebt,
    };
  }, [row, b.acct, b.market, depRaw, amtRaw, cf]);

  const spendRaw = parse(spend, 6);
  const buyPreview = useMemo(() => {
    if (src !== "buy" || !b.acct || !b.rows || spendRaw < 0n || amtRaw < 0n) return undefined;
    const usd = (Number(spendRaw) / 1e6) * (1 - BUY_SLIPPAGE_BPS / 10_000);
    const legs = basket ? BIG7 : [sym];
    const cfOf = (s: string) => b.market?.factors[s] ?? b.rows!.find((r) => r.reserve.symbol === s)?.reserve.collateralFactor ?? 0;
    const weighted = legs.reduce((sum, s) => sum + (usd / legs.length) * cfOf(s), 0);
    const addDebt = Number(amtRaw) / 1e6;
    return {
      h: healthAfter(b.acct, weighted, 1, addDebt),
      room: Math.min(safeBorrowUsd(b.acct, weighted, 1), b.market?.usdcAvailable ?? 0),
      debtAfter: b.acct.debtUsd + addDebt,
    };
  }, [src, basket, sym, b.acct, b.rows, b.market, spendRaw, amtRaw]);

  const marginRaw = parse(margin, 6);
  const levPreview = useMemo(() => {
    if (src !== "lev" || !b.acct || !row || marginRaw <= 0n) return undefined;
    const m = Number(marginRaw) / 1e6;
    const debt = (m * (lev - 10_000)) / 10_000;
    const fee = FEE_WALLET ? ((m + debt) * Number(LEVERAGE_FEE_BPS)) / 10_000 : 0;
    const size = (m - fee + debt) * (1 - BUY_SLIPPAGE_BPS / 10_000);
    const h = healthAfter(b.acct, size * cf, 1, debt);
    return { m, debt, fee, size, h, firstOk: m - fee >= MIN_PORT_USDC, debtOk: debt >= MIN_PORT_USDC };
  }, [src, b.acct, row, marginRaw, lev, cf]);

  if (geoBlocked) {
    return (
      <GeoBlocked what="Borrowing" note="You can still see the rates and verify every contract onchain." />
    );
  }

  return (
    <section className="card pad">
      {/* On /borrow the page heading already says "without selling", so only the Loop card has its own title */}
      {mode === "lev" && (
        <div className="disp card-title" style={{ marginTop: 0 }}>
          Loop a stock.
        </div>
      )}
      <p className="muted" style={{ fontSize: 14, marginTop: mode === "lev" ? 8 : 0 }}>
        {b.market ? (
          t("borrow.ready", { amount: big(b.market.usdcAvailable), apy: pct(b.market.borrowApy) })
        ) : (
          t("borrow.reading")
        )}
      </p>
      {mode !== "lev" && <VaultBorrowNote address={address} />}

      {mode !== "lev" && <div role="tablist" aria-label="Where the collateral comes from" style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--raised)", marginTop: 16 }}>
        {(
          [
            ["hold", t("borrow.hold")],
            ["buy", t("borrow.buy")],
            ...(address && hasPosition ? ([["repay", t("borrow.repayTab")]] as const) : []),
          ] as const
        ).map(([k, label]) => (
          <button aria-busy={Boolean(busy) || undefined}
            key={k}
            role="tab"
            aria-selected={src === k}
            disabled={busy}
            onClick={() => {
              setSrc(k);
              if (k !== "buy") setBasket(false);
              b.reset();
            }}
            className="btn btn-sm"
            style={{ flex: 1, minWidth: 0, padding: "0 8px", whiteSpace: "normal", lineHeight: 1.15, boxShadow: "none", background: src === k ? "#fff" : "transparent", color: "var(--ink)" }}
          >
            {label}
          </button>
        ))}
      </div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        {src === "buy" && (
          <button aria-busy={Boolean(busy) || undefined}
            onClick={() => setBasket(true)}
            disabled={busy}
            className="btn btn-sm"
            style={{ background: basket ? "var(--blue)" : "#fff", color: basket ? "#fff" : "var(--ink)", border: "1px solid var(--line-hi)", boxShadow: "none" }}
          >
            Big 7 basket
          </button>
        )}
        {(b.rows ?? []).map((r) => {
          const on = !basket && r.reserve.symbol === sym;
          const f = b.market?.factors[r.reserve.symbol] ?? r.reserve.collateralFactor;
          return (
            <button aria-busy={Boolean(busy) || undefined}
              key={r.reserve.symbol}
              onClick={() => {
                setSym(r.reserve.symbol);
                setBasket(false);
              }}
              disabled={busy}
              className="btn btn-sm"
              style={{ background: on ? "var(--ink)" : "#fff", color: on ? "#fff" : "var(--ink)", border: "1px solid var(--line-hi)", boxShadow: "none" }}
            >
              {r.reserve.symbol}
              <span className="num" style={{ opacity: 0.7, marginLeft: 6 }} title="Max LTV: the most you can borrow against this stock, as a share of its value">
                {Math.round(f * 100)}% max LTV
              </span>
            </button>
          );
        })}
      </div>
      {b.loadError && <p className="err" role="alert" style={{ marginTop: 16 }}>Couldn&apos;t load the market: {b.loadError}</p>}

      {src === "buy" && b.acct && buyPreview && (
        <>
          <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
            <label style={{ fontSize: 13, color: "var(--g60)" }}>
              {t("borrow.spend", { min: MIN_PORT_USDC, max: MAX_PORT_USDC })}
              <input className="input num" inputMode="decimal" placeholder="0" value={spend} onChange={(e) => setSpend(e.target.value)} disabled={busy} />
            </label>
            <label style={{ fontSize: 13, color: "var(--g60)" }}>
              {t("borrow.borrowUsdc")}
              <button className="linkish" onClick={() => setAmt((Math.floor(buyPreview.room * 100) / 100).toFixed(2))} style={{ marginLeft: 8 }}>
                {t("borrow.safeMax", { amount: usdN(buyPreview.room) })}
              </button>
              <input className="input num" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value)} disabled={busy} />
            </label>
            <HealthBar h={buyPreview.h} />
            {buyPreview.debtAfter > 0 && Number.isFinite(buyPreview.h) && buyPreview.h > 1 && (
              <WorstCase
                dropPct={(1 - 1 / buyPreview.h) * 100}
                line={t("worst.basket")}
              />
            )}
          </div>
          <AttestBox attest={attest} setAttest={setAttest} />
          <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
            {!address ? (
              <ConnectPrompt />
            ) : (
              <button aria-busy={Boolean(busy) || undefined}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                disabled={
                  !attest ||
                  busy ||
                  spendRaw < 0n ||
                  amtRaw < 0n ||
                  Number(spendRaw) / 1e6 < MIN_PORT_USDC ||
                  Number(spendRaw) / 1e6 > MAX_PORT_USDC ||
                  !b.builderCodeConfigured
                }
                onClick={() => {
                  setClosing(false);
                  b.buyAndBorrow({ stock: basket ? undefined : sym, basketId: basket ? "big7" : undefined, spend: spendRaw, amount: amtRaw, slippageBps: BUY_SLIPPAGE_BPS, attestNonUS: attest });
                }}
              >
                {busy && !closing ? b.step ?? "Working…" : amtRaw > 0n ? `Buy ${basket ? "Big 7" : sym} and borrow ${usdN(Number(amtRaw) / 1e6)}` : `Buy ${basket ? "Big 7" : sym} and deposit`}
              </button>
            )}
          </div>
          <BatchHint />
          <Result b={b} />
        </>
      )}

      {src === "lev" && b.acct && row && (
        <>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            {([15000, 20000] as const).map((x) => (
              <button aria-busy={Boolean(busy) || undefined}
                key={x}
                onClick={() => setLev(x)}
                disabled={busy}
                className="btn btn-sm"
                style={{ flex: 1, background: lev === x ? "var(--blue)" : "#fff", color: lev === x ? "#fff" : "var(--ink)", border: "1px solid var(--line-hi)", boxShadow: "none" }}
              >
                {x / 10_000}x
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
            <label style={{ fontSize: 13, color: "var(--g60)" }}>
              Your USDC (min $3, max ${MAX_PORT_USDC})
              <input className="input num" inputMode="decimal" placeholder="0" value={margin} onChange={(e) => setMargin(e.target.value)} disabled={busy} />
            </label>
            {FEE_WALLET && !levPreview && (
              <p style={{ fontSize: 13, color: "var(--g60)", margin: 0 }}>
                Opening a loop costs {Number(LEVERAGE_FEE_BPS) / 100}% of the position size, shown before you confirm.
              </p>
            )}
            {levPreview && (
              <>
                <div className="soft" style={{ padding: 18, borderRadius: 18, display: "grid", gap: 8, fontSize: 14 }}>
                  <div className="rule"><span>Position size</span><span className="num">{usdN(levPreview.size)} of {sym}</span></div>
                  <div className="rule"><span>USDC borrowed</span><span className="num">{usdN(levPreview.debt)}</span></div>
                  <div className="rule"><span>Fee ({Number(LEVERAGE_FEE_BPS) / 100}%)</span><span className="num">{usdN(levPreview.fee)}</span></div>
                  <div className="rule"><span>Borrow APY</span><span className="num">{b.market ? pct(b.market.borrowApy) : "…"}</span></div>
                </div>
                <HealthBar h={levPreview.h} />
                {levPreview.h < minHealthNow() && (
                  <p className="err" role="alert" style={{ margin: 0, fontSize: 13 }}>
                    {minHealthNow() === WEEKEND_MIN_HEALTH
                      ? `Market closed: health must stay at ${WEEKEND_MIN_HEALTH} or more. Try 1.5x or a smaller size.`
                      : `Health must stay at ${MIN_HEALTH} or more. Try 1.5x or a smaller size.`}
                  </p>
                )}
                {Number.isFinite(levPreview.h) && levPreview.h > 1 && (
                  <WorstCase dropPct={(1 - 1 / levPreview.h) * 100} line={`If ${sym} falls this much, your position can be liquidated.`} />
                )}
              </>
            )}
          </div>
          <AttestBox attest={attest} setAttest={setAttest} />
          <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
            {!address ? (
              <ConnectPrompt />
            ) : (
              <button aria-busy={Boolean(busy) || undefined}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                disabled={
                  !attest ||
                  busy ||
                  !levPreview ||
                  !levPreview.firstOk ||
                  !levPreview.debtOk ||
                  levPreview.m < 3 ||
                  levPreview.m > MAX_PORT_USDC ||
                  levPreview.h < minHealthNow() ||
                  !STOCK_LOOP ||
                  !b.builderCodeConfigured
                }
                onClick={() => {
                  setClosing(false);
                  b.leverage({
                    stock: sym,
                    margin: marginRaw,
                    levBps: BigInt(lev),
                    slippageBps: BUY_SLIPPAGE_BPS,
                    attestNonUS: attest,
                  });
                }}
              >
                {busy && !closing ? b.step ?? "Working…" : !STOCK_LOOP ? "Loop is switching on soon" : `Loop ${sym} ${lev / 10_000}x`}
              </button>
            )}
          </div>
          {address && b.acct.debtRaw > 0n && row.supplied > 0n && row.usingAsCollateral && (
            <div className="soft" style={{ padding: 16, borderRadius: 18, marginTop: 14, display: "grid", gap: 8 }}>
              <div style={{ fontSize: 14 }}>
                <strong>Close position.</strong> Repays your {usdN(b.acct.debtUsd)} loan with {sym}. The rest comes back to you.
              </div>
              {marketClosed(Date.now()) && (
                <div className="muted" style={{ fontSize: 13 }}>
                  US markets are closed. If {sym}&apos;s Base pool is more than 3% below the last close, closing here can fail until they
                  open. You can still repay the loan any time with your own USDC under Repay on{" "}
                  <a href="/borrow">Lending</a>.
                </div>
              )}
              <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={!attest || busy || !b.builderCodeConfigured} onClick={() => { setClosing(true); b.closePosition(row, BUY_SLIPPAGE_BPS, attest); }}>
                {busy && closing ? b.step ?? "Working…" : `Close position with ${sym}`}
              </button>
            </div>
          )}
          <Result b={b} />
        </>
      )}

      {src === "hold" && row && preview && b.acct && (
        <>
          <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 16, display: "grid", gap: 8, fontSize: 14 }}>
            <div className="rule">
              <span>
                <Term label="NAV">{row.reserve.symbol} price</Term>
              </span>
              <span className="num">{usdN(row.price)}</span>
            </div>
            <div className="rule">
              <span>Max LTV</span>
              <span className="num">{Math.round(cf * 100)}%</span>
            </div>
          </div>

          <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
            <label style={{ fontSize: 13, color: "var(--g60)" }}>
              {t("borrow.deposit", { sym: row.reserve.symbol })}
              {address && (
                <button className="linkish" onClick={() => setDep(formatUnits(row.wallet, 8))} style={{ marginLeft: 8 }}>
                  {t("borrow.max", { qty: qty(row.wallet) })}
                </button>
              )}
              <input className="input num" inputMode="decimal" placeholder="0" value={dep} onChange={(e) => setDep(e.target.value)} disabled={busy} />
            </label>
            <label style={{ fontSize: 13, color: "var(--g60)" }}>
              {t("borrow.borrowUsdc")}
              <button className="linkish" onClick={() => setAmt((Math.floor(preview.room * 100) / 100).toFixed(2))} style={{ marginLeft: 8 }}>
                {t("borrow.safeMax", { amount: usdN(preview.room) })}
              </button>
              <input className="input num" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value)} disabled={busy} />
            </label>
            <HealthBar h={preview.h} />
            {cf <= 0 ? (
              <p className="err" role="alert">{row.reserve.symbol} isn&apos;t accepted as collateral right now. You can still repay and withdraw.</p>
            ) : preview.debtAfter > 0 && preview.liq > 0 ? (
              <WorstCase
                dropPct={Math.max(0, (1 - preview.liq / row.price) * 100)}
                line={t("worst.single", { sym: row.reserve.symbol, liq: usdN(preview.liq), price: usdN(row.price), min: MIN_HEALTH })}
              />
            ) : (
              <div style={{ fontSize: 13, color: "var(--g60)" }}>
                {preview.debtAfter > 0 ? t("borrow.covered") : t("borrow.noRisk")}
              </div>
            )}
          </div>

          {LOAN_GUARD && amtRaw > 0n && (
            <label className="rule" style={{ minHeight: 44, fontSize: 14, gap: 10, justifyContent: "flex-start", cursor: "pointer", marginTop: 12 }}>
              <input type="checkbox" checked={guardOn} onChange={(e) => setGuardOn(e.target.checked)} disabled={busy} />
              <span>
                Keep {usdN(Number((amtRaw * GUARD_SHARE_BPS) / 10_000n) / 1e6)} (15%) in Loan Guard. It repays your loan if health drops. {atomic === false ? "Adds a few confirms." : "Same confirmation."}
              </span>
            </label>
          )}

          <AttestBox attest={attest} setAttest={setAttest} />

          <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
            {!address ? (
              <ConnectPrompt />
            ) : (
              <>
                <button aria-busy={Boolean(busy) || undefined}
                  className="btn btn-blue"
                  style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                  disabled={!attest || busy || depRaw < 0n || amtRaw < 0n || (depRaw === 0n && amtRaw === 0n) || (cf <= 0 && depRaw > 0n) || !b.builderCodeConfigured}
                  onClick={() => { setClosing(false); b.borrow(row, depRaw, amtRaw, attest, LOAN_GUARD && guardOn ? (amtRaw * GUARD_SHARE_BPS) / 10_000n : 0n); }}
                >
                  {busy && !closing
                    ? b.step ?? "Working…"
                    : amtRaw > 0n
                      ? `${depRaw > 0n ? "Deposit and borrow" : "Borrow"} ${usdN(Number(amtRaw) / 1e6)}${LOAN_GUARD && guardOn ? " + Loan Guard" : ""}`
                      : "Deposit"}
                </button>
              </>
            )}
          </div>
          <BatchHint />
          <Result b={b} />
          <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 14 }}>
            Self-custody. Variable rate. Loans can be liquidated if the stock falls.
          </p>
        </>
      )}

      {src === "repay" && row && b.acct && address && (
        <>
          <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 16, display: "grid", gap: 8, fontSize: 14 }}>
            <div className="rule">
              <span>Your loan</span>
              <span className="num">{usdN(b.acct.debtUsd)}</span>
            </div>
            <div className="rule">
              <span>Health factor</span>
              <span className="num">{Number.isFinite(b.acct.health) ? b.acct.health.toFixed(2) : "∞"}</span>
            </div>
            <div className="rule">
              <span>{row.reserve.symbol} deposited</span>
              <span className="num">{qty(row.supplied)}</span>
            </div>
          </div>
          <AttestBox attest={attest} setAttest={setAttest} />
          <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
            {b.acct.debtRaw > 0n || row.supplied > 0n ? (
              <button aria-busy={Boolean(busy) || undefined}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                disabled={!attest || busy}
                onClick={() => { setClosing(false); b.repayAndWithdraw(row, attest); }}
              >
                {busy && !closing
                  ? b.step ?? "Working…"
                  : b.acct.debtRaw > 0n
                    ? row.supplied > 0n ? `Repay ${usdN(b.acct.debtUsd)} and withdraw ${row.reserve.symbol}` : `Repay ${usdN(b.acct.debtUsd)}`
                    : `Withdraw ${row.reserve.symbol}`}
              </button>
            ) : (
              <p className="muted" style={{ fontSize: 14, margin: 0 }}>No {row.reserve.symbol} deposited. Pick another stock above.</p>
            )}
            {b.acct.debtRaw > 0n && row.supplied > 0n && row.usingAsCollateral && (
              <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={!attest || busy || !b.builderCodeConfigured} onClick={() => { setClosing(true); b.closePosition(row, BUY_SLIPPAGE_BPS, attest); }}>
                {busy && closing ? b.step ?? "Working…" : `No USDC? Repay with ${sym}`}
              </button>
            )}
          </div>
          <BatchHint />
          <Result b={b} />
        </>
      )}
    </section>
  );
}
