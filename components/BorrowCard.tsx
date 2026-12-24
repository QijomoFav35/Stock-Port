"use client";
import { marketClosed } from "@/lib/marketClock";
import GeoBlocked from "@/components/GeoBlocked";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import VaultBorrowNote from "@/components/VaultBorrowNote";
import { useAccount, useWalletClient } from "wagmi";
import BatchHint, { useAtomic } from "@/components/BatchHint";
import { formatUnits, parseUnits } from "viem";
import { AssetArrow, AssetButton, AssetLines, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, AssetStack, AssetTabs, inputAmount } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useBorrow, healthAfter, liquidationPrice, safeBorrowUsd, type StockRow } from "@/hooks/useBorrow";
import { MIN_HEALTH, WEEKEND_MIN_HEALTH, minHealthNow } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { STOCK_LOOP } from "@/lib/stockLoop";

/** Share of a new loan parked in Loan Guard when the one-click option is on. */
const GUARD_SHARE_BPS = 1500n;
import { FEE_WALLET, LEVERAGE_FEE_BPS, MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import { useT } from "@/components/LangProvider";
import { usd as usdN } from "@/lib/format";
import Success from "@/components/Success";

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
  const [attest, setAttest] = useEligible();
  const [sheet, setSheet] = useState(false);
  const usdc = useUsdcBalance(address, b.status);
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

  const stocks = b.rows ?? [];
  const cfOf = (r: StockRow) => b.market?.factors[r.reserve.symbol] ?? r.reserve.collateralFactor;
  const ltv = `${Math.round(cf * 100)}% LTV`;
  const loading = !b.acct || !row;
  const usdcMax = usdc === undefined ? 0n : usdc < parseUnits(String(MAX_PORT_USDC), 6) ? usdc : parseUnits(String(MAX_PORT_USDC), 6);
  const spendN = Number(spendRaw) / 1e6;
  const bought = basket ? "Big 7" : sym;
  const usdcButton = <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />;
  const stockButton = basket ? (
    <AssetButton symbol="Big 7" sub="7 stocks" icon={<AssetStack symbols={BIG7} />} disabled={busy} onClick={() => setSheet(true)} />
  ) : (
    <AssetButton symbol={sym} sub={row ? ltv : "Base"} disabled={busy} onClick={() => setSheet(true)} />
  );
  const balance = address && <>Balance {usdc === undefined ? "…" : usdN(Number(usdc) / 1e6)}</>;
  const partOf = (raw: bigint, p: number, d: number) => inputAmount((raw * BigInt(p)) / 100n, d);
  const safeMax = (room: number) => (
    <button type="button" className="linkish" disabled={busy || room <= 0} onClick={() => setAmt((Math.floor(room * 100) / 100).toFixed(2))}>
      {t("borrow.safeMax", { amount: usdN(room) })}
    </button>
  );
  /** What the main button says while something is missing. */
  const wait = (missing?: string) => (busy && !closing ? (b.step ?? "Working…") : loading ? (b.loadError ? "Try again in a minute" : "Loading…") : (missing ?? (!attest ? "Tick the box above to continue" : undefined)));
  const cta = (label: string, disabled: boolean, run: () => void) => (
    <button
      type="button"
      aria-busy={busy || undefined}
      className="btn btn-blue ax-cta"
      disabled={loading || !attest || busy || disabled}
      onClick={() => {
        setClosing(false);
        run();
      }}
    >
      {label}
    </button>
  );
  const connect = (
    <div style={{ marginTop: 18 }}>
      <ConnectPrompt />
    </div>
  );

  return (
    <section className="card pad">
      {mode !== "lev" && (
        <AssetTabs
          label="Where the collateral comes from"
          tabs={[["hold", t("borrow.hold")], ["buy", t("borrow.buy")], ...(address && hasPosition ? ([["repay", t("borrow.repayTab")]] as const) : [])]}
          on={src as "hold" | "buy" | "repay"}
          disabled={busy}
          onChange={(k) => {
            setSrc(k);
            setAmt("");
            if (k !== "buy") setBasket(false);
            b.reset();
          }}
        />
      )}
      {mode === "lev" && (
        <AssetTabs
          label="How much to loop"
          tabs={[
            ["15000", "1.5x"],
            ["20000", "2x"],
          ]}
          on={String(lev) as "15000" | "20000"}
          disabled={busy}
          onChange={(x) => setLev(Number(x) as 15000 | 20000)}
        />
      )}
      {sheet && (
        <AssetSheet title="Choose a stock" onClose={() => setSheet(false)}>
          <div className="ax-list">
            {src === "buy" && (
              <AssetRow
                logo={<AssetStack symbols={BIG7} size={36} />}
                title="Big 7 basket"
                sub="7 stocks"
                on={basket}
                onClick={() => {
                  setBasket(true);
                  setAmt("");
                  setSheet(false);
                }}
              />
            )}
            {stocks.map((r) => (
              <AssetRow
                key={r.reserve.symbol}
                logo={<AssetLogo symbol={r.reserve.symbol} size={36} />}
                title={r.reserve.symbol}
                sub={`${Math.round(cfOf(r) * 100)}% max LTV`}
                right={usdN(r.price)}
                rightSub={src === "repay" ? (r.supplied > 0n ? `${qty(r.supplied)} deposited` : undefined) : r.wallet > 0n ? `${qty(r.wallet)} held` : undefined}
                on={!basket && r.reserve.symbol === sym}
                onClick={() => {
                  setSym(r.reserve.symbol);
                  setDep("");
                  setAmt("");
                  setBasket(false);
                  setSheet(false);
                }}
              />
            ))}
          </div>
        </AssetSheet>
      )}

      {src === "buy" && (
        <>
          <AssetPanel
            label="You pay"
            value={spend}
            onChange={setSpend}
            disabled={busy}
            quick={usdcMax > 0n && <AssetQuick onPick={(p) => setSpend(partOf(usdcMax, p, 6))} disabled={busy} />}
            foot={`From $${MIN_PORT_USDC} to $${MAX_PORT_USDC}`}
            right={balance}
          >
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel label="Deposit" value={spendN > 0 ? usdN(spendN) : ""}>
            {stockButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel
            label="Borrow"
            value={amt}
            onChange={setAmt}
            disabled={busy}
            right={buyPreview && safeMax(buyPreview.room)}
          >
            {usdcButton}
          </AssetPanel>
          <AssetLines rows={[["Borrow APY", b.market ? pct(b.market.borrowApy) : "…"]]} />
          {buyPreview && amtRaw > 0n && (
            <div className="ax-body">
              <HealthBar h={buyPreview.h} />
              {buyPreview.debtAfter > 0 && Number.isFinite(buyPreview.h) && buyPreview.h > 1 && <WorstCase dropPct={(1 - 1 / buyPreview.h) * 100} line={t("worst.basket")} />}
            </div>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                wait(
                  !(spendN > 0) || amtRaw < 0n ? "Enter an amount" : spendN < MIN_PORT_USDC ? `Minimum is $${MIN_PORT_USDC}` : spendN > MAX_PORT_USDC ? `Maximum is $${MAX_PORT_USDC}` : usdc !== undefined && spendRaw > usdc ? "Not enough USDC" : amtRaw > 0n && !!buyPreview && buyPreview.h < minHealthNow() ? "Health is too low" : undefined,
                ) ?? (amtRaw > 0n ? `Buy ${bought} and borrow ${usdN(Number(amtRaw) / 1e6)}` : `Buy ${bought} and deposit`),
                spendRaw < 0n || amtRaw < 0n || spendN < MIN_PORT_USDC || spendN > MAX_PORT_USDC || (usdc !== undefined && spendRaw > usdc) || (amtRaw > 0n && !!buyPreview && buyPreview.h < minHealthNow()) || !b.builderCodeConfigured,
                () => b.buyAndBorrow({ stock: basket ? undefined : sym, basketId: basket ? "big7" : undefined, spend: spendRaw, amount: amtRaw, slippageBps: BUY_SLIPPAGE_BPS, attestNonUS: attest }),
              )}
          <BatchHint />
        </>
      )}

      {src === "lev" && (
        <>
          <AssetPanel
            label="You pay"
            value={margin}
            onChange={setMargin}
            disabled={busy}
            quick={usdcMax > 0n && <AssetQuick onPick={(p) => setMargin(partOf(usdcMax, p, 6))} disabled={busy} />}
            foot={`From $3 to $${MAX_PORT_USDC}`}
            right={balance}
          >
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel
            label="Your position"
            value={levPreview && row && row.price > 0 ? (levPreview.size / row.price).toLocaleString("en-US", { maximumSignificantDigits: 4 }) : ""}
            foot={levPreview ? `About ${usdN(levPreview.size)}` : undefined}
          >
            {stockButton}
          </AssetPanel>
          <AssetLines
            rows={[
              ["USDC borrowed", levPreview ? usdN(levPreview.debt) : "$0.00"],
              ["Borrow APY", b.market ? pct(b.market.borrowApy) : "…"],
              ...(FEE_WALLET ? ([[`Fee, ${Number(LEVERAGE_FEE_BPS) / 100}% of the position`, levPreview ? usdN(levPreview.fee) : "$0.00"]] as [string, string][]) : []),
            ]}
          />
          {levPreview && (
            <div className="ax-body">
              <HealthBar h={levPreview.h} />
              {levPreview.h < minHealthNow() && (
                <p className="err" role="alert" style={{ margin: 0, fontSize: 13 }}>
                  {minHealthNow() === WEEKEND_MIN_HEALTH
                    ? `Market closed: health must stay at ${WEEKEND_MIN_HEALTH} or more. Try 1.5x or a smaller size.`
                    : `Health must stay at ${MIN_HEALTH} or more. Try 1.5x or a smaller size.`}
                </p>
              )}
              {Number.isFinite(levPreview.h) && levPreview.h > 1 && <WorstCase dropPct={(1 - 1 / levPreview.h) * 100} line={`If ${sym} falls this much, your position can be liquidated.`} />}
            </div>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                !STOCK_LOOP
                  ? "Loop is switching on soon"
                  : (wait(
                      !levPreview
                        ? "Enter an amount"
                        : levPreview.m < 3 || !levPreview.firstOk || !levPreview.debtOk
                          ? "Amount is too small"
                          : levPreview.m > MAX_PORT_USDC
                            ? `Maximum is $${MAX_PORT_USDC}`
                            : usdc !== undefined && marginRaw > usdc
                              ? "Not enough USDC"
                              : levPreview.h < minHealthNow()
                                ? "Health is too low"
                                : undefined,
                    ) ?? `Loop ${sym} ${lev / 10_000}x`),
                !levPreview ||
                  !levPreview.firstOk ||
                  !levPreview.debtOk ||
                  levPreview.m < 3 ||
                  levPreview.m > MAX_PORT_USDC ||
                  (usdc !== undefined && marginRaw > usdc) ||
                  levPreview.h < minHealthNow() ||
                  !STOCK_LOOP ||
                  !b.builderCodeConfigured,
                () => b.leverage({ stock: sym, margin: marginRaw, levBps: BigInt(lev), slippageBps: BUY_SLIPPAGE_BPS, attestNonUS: attest }),
              )}
          {address && b.acct && row && b.acct.debtRaw > 0n && row.supplied > 0n && row.usingAsCollateral && (
            <div className="soft" style={{ padding: 16, borderRadius: 18, marginTop: 14, display: "grid", gap: 8 }}>
              <div style={{ fontSize: 14 }}>
                <strong>Close position.</strong> Repays your {usdN(b.acct.debtUsd)} loan with {sym}. The rest comes back to you.
              </div>
              {marketClosed(Date.now()) && (
                <div className="muted" style={{ fontSize: 13 }}>
                  US markets are closed. If {sym}&apos;s Base pool is more than 3% below the last close, closing here can fail until they
                  open. You can still repay the loan any time with your own USDC under Repay on <a href="/borrow">Borrow</a>.
                </div>
              )}
              <button
                type="button"
                aria-busy={busy || undefined}
                className="btn btn-ghost"
                disabled={!attest || busy || !b.builderCodeConfigured}
                onClick={() => {
                  setClosing(true);
                  b.closePosition(row, BUY_SLIPPAGE_BPS, attest);
                }}
              >
                {busy && closing ? (b.step ?? "Working…") : `Close position with ${sym}`}
              </button>
            </div>
          )}
        </>
      )}

      {src === "hold" && (
        <>
          <AssetPanel
            label="Deposit"
            value={dep}
            onChange={setDep}
            disabled={busy}
            quick={!!row && row.wallet > 0n && <AssetQuick onPick={(p) => setDep(partOf(row.wallet, p, 8))} disabled={busy} />}
            foot={row && depRaw > 0n ? usdN((Number(depRaw) / 1e8) * row.price) : undefined}
            right={address && <>Balance {row ? qty(row.wallet) : "…"}</>}
          >
            {stockButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel
            label="Borrow"
            value={amt}
            onChange={setAmt}
            disabled={busy}
            foot={amtRaw > 0n ? usdN(Number(amtRaw) / 1e6) : undefined}
            right={preview && safeMax(preview.room)}
          >
            {usdcButton}
          </AssetPanel>
          <AssetLines
            rows={[
              ["Borrow APY, variable", b.market ? pct(b.market.borrowApy) : "…"],
              ["Ready to borrow", b.market ? `${big(b.market.usdcAvailable)} USDC` : "…"],
              [`${sym} price`, row ? usdN(row.price) : "…"],
            ]}
          />
          <VaultBorrowNote address={address} />
          {row && preview && (depRaw > 0n || preview.debtAfter > 0 || cf <= 0) && (
            <div className="ax-body">
              <HealthBar h={preview.h} />
              {cf <= 0 ? (
                <p className="err" role="alert">
                  {sym} isn&apos;t accepted as collateral right now. You can still repay and withdraw.
                </p>
              ) : preview.debtAfter > 0 && preview.liq > 0 ? (
                <WorstCase
                  dropPct={Math.max(0, (1 - preview.liq / row.price) * 100)}
                  line={t("worst.single", { sym, liq: usdN(preview.liq), price: usdN(row.price), min: MIN_HEALTH })}
                />
              ) : (
                <div style={{ fontSize: 13, color: "var(--g60)" }}>{preview.debtAfter > 0 ? t("borrow.covered") : t("borrow.noRisk")}</div>
              )}
            </div>
          )}
          {LOAN_GUARD && amtRaw > 0n && (
            <label className="ax-check">
              <input type="checkbox" checked={guardOn} onChange={(e) => setGuardOn(e.target.checked)} disabled={busy} />
              <span>
                Keep {usdN(Number((amtRaw * GUARD_SHARE_BPS) / 10_000n) / 1e6)} (15%) in Loan Guard. It repays your loan if health drops. {atomic === false ? "Adds a few confirms." : "Same confirmation."}
              </span>
            </label>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                wait(depRaw < 0n || amtRaw < 0n || (depRaw === 0n && amtRaw === 0n) ? "Enter an amount" : row && depRaw > row.wallet ? `Not enough ${sym}` : amtRaw > 0n && !!preview && preview.h < minHealthNow() ? "Health is too low" : undefined) ??
                  (amtRaw > 0n ? `${depRaw > 0n ? "Deposit and borrow" : "Borrow"} ${usdN(Number(amtRaw) / 1e6)}` : "Deposit"),
                depRaw < 0n || amtRaw < 0n || (depRaw === 0n && amtRaw === 0n) || (!!row && depRaw > row.wallet) || (cf <= 0 && depRaw > 0n) || (amtRaw > 0n && !!preview && preview.h < minHealthNow()) || !b.builderCodeConfigured,
                () => {
                  if (row) b.borrow(row, depRaw, amtRaw, attest, LOAN_GUARD && guardOn ? (amtRaw * GUARD_SHARE_BPS) / 10_000n : 0n);
                },
              )}
          <BatchHint />
          <p className="ax-note">Loans can be liquidated if the stock falls.</p>
        </>
      )}

      {src === "repay" && row && b.acct && address && (
        <>
          <AssetPanel label="You repay" value={b.acct.debtRaw > 0n ? (Number(b.acct.debtRaw) / 1e6).toFixed(2) : ""} foot="The full loan" right={balance}>
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel label="You get back" value={row.supplied > 0n ? qty(row.supplied) : ""} foot={row.supplied > 0n ? usdN((Number(row.supplied) / 1e8) * row.price) : undefined}>
            {stockButton}
          </AssetPanel>
          <AssetLines rows={[["Health factor now", Number.isFinite(b.acct.health) ? b.acct.health.toFixed(2) : "∞"]]} />
          <Eligibility ok={attest} onChange={setAttest} />
          {b.acct.debtRaw > 0n || row.supplied > 0n ? (
            cta(
              wait() ?? (b.acct.debtRaw > 0n ? (row.supplied > 0n ? `Repay and withdraw ${sym}` : `Repay ${usdN(Number(b.acct.debtRaw) / 1e6)}`) : `Withdraw ${sym}`),
              false,
              () => b.repayAndWithdraw(row, attest),
            )
          ) : (
            <p className="ax-note">No {sym} deposited. Pick another stock above.</p>
          )}
          {b.acct.debtRaw > 0n && row.supplied > 0n && row.usingAsCollateral && (
            <button
              type="button"
              aria-busy={busy || undefined}
              className="btn btn-ghost ax-cta"
              style={{ marginTop: 8 }}
              disabled={!attest || busy || !b.builderCodeConfigured}
              onClick={() => {
                setClosing(true);
                b.closePosition(row, BUY_SLIPPAGE_BPS, attest);
              }}
            >
              {busy && closing ? (b.step ?? "Working…") : `No USDC? Repay with ${sym}`}
            </button>
          )}
          <BatchHint />
        </>
      )}

      {b.loadError && (
        <p className="err" role="alert">
          Couldn&apos;t load the market: {b.loadError}
        </p>
      )}
      <Result b={b} />
    </section>
  );
}
