"use client";
import SignSteps from "@/components/SignSteps";
import { useAtomic } from "@/hooks/useAtomic";
import GeoBlocked from "@/components/GeoBlocked";
import { useEffect, useMemo, useState } from "react";
import VaultBorrowNote from "@/components/VaultBorrowNote";
import { useAccount, useWalletClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { AssetArrow, AssetButton, AssetLines, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, AssetStack, AssetTabs, inputAmount } from "@/components/AssetPanel";
import Eligibility, { useEligible } from "@/components/Eligibility";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useBorrow, healthAfter, liquidationPrice, safeBorrowUsd, type StockRow } from "@/hooks/useBorrow";
import { MIN_HEALTH, SAFE_HEALTH, minHealthNow } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { STOCK_LOOP, canLoop, loopSteps } from "@/lib/stockLoop";

/** Share of a new loan parked in Loan Guard when the one-click option is on. */
const GUARD_SHARE_BPS = 1500n;
import { FEE_WALLET, LEVERAGE_FEE_BPS, MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import { useT } from "@/components/LangProvider";
import { floor2, usd as usdN } from "@/lib/format";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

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
  const tr = useTr();
  return (
    <>
      {b.status === "success" && <Success kind="borrow" />}
      {/* A multi-step action that stopped halfway keeps its links, so you can see what went through. */}
      {b.status !== "success" && b.hashes.length > 0 && (
        <div style={{ marginTop: 12, fontSize: 14 }}>{tr.rich("Sent so far: {0}", b.hashes.map((h) => (
            <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{tr("View tx")}</a>
          )))}</div>
      )}
      {b.error && <p className="err" role="alert">{tr(b.error)}</p>}
    </>
  );
}

const tooLow = (h?: number) => (h === undefined ? "Health is too low" : `Health would be ${floor2(h).toFixed(2)}, minimum ${minHealthNow().toFixed(2)}`);

function HealthBar({ h }: { h: number }) {
  const tr = useTr();
  const t = useT();
  const label = t(!Number.isFinite(h) ? "borrow.noLoan" : h >= SAFE_HEALTH ? "borrow.safe" : h >= MIN_HEALTH ? "borrow.watch" : "borrow.atRisk");
  const color = !Number.isFinite(h) || h >= SAFE_HEALTH ? "#B6F569" : h >= MIN_HEALTH ? "#FFD12F" : "#FC401F";
  const fill = !Number.isFinite(h) ? 100 : Math.max(4, Math.min(100, (h - 1) * 100));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--g60)" }}>
        <span>{t("borrow.healthAfter")}</span>
        <span className="num" style={{ color: "var(--ink)", fontWeight: 600 }}>
          {Number.isFinite(h) ? floor2(h).toFixed(2) : "∞"} · {tr(label)}
        </span>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: "var(--raised)", marginTop: 6, overflow: "hidden" }}>
        <div style={{ width: `${fill}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}

/** Borrow USDC against a tokenized stock on Aave V4, without selling it. */
export default function BorrowCard({ geoBlocked, initial = "NVDAc", mode }: { geoBlocked: boolean; initial?: string; mode?: "lev" }) {
  const tr = useTr();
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
  const atomic = useAtomic();
  const [guardOn, setGuardOn] = useState(true);
  // Wallets that confirm one by one: Loan Guard is opt-in, so the loan itself stays a short flow.
  useEffect(() => {
    if (atomic === false) setGuardOn(false);
  }, [atomic]);
  const [src, setSrc] = useState<"hold" | "buy" | "lev" | "repay">(mode ?? "hold");
  const [margin, setMargin] = useState("");
  const [levWant, setLev] = useState(15000);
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

  // Riskier stocks have lower limits, so each one shows only the sizes it can open right now.
  const steps = useMemo(() => (row ? loopSteps(cf) : [15000]), [row, cf]);
  const lev = steps.includes(levWant) ? levWant : (steps.filter((l) => l < levWant).pop() ?? steps[0]);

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
    if (src !== "lev" || !b.acct || !row || marginRaw <= 0n || !lev) return undefined;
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

  const stocks = (b.rows ?? []).filter((r) => src !== "lev" || canLoop(r.reserve.symbol));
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
  const balance = address && <>{tr.rich("Balance {0}", usdc === undefined ? "…" : usdN(Number(usdc) / 1e6))}</>;
  const partOf = (raw: bigint, p: number, d: number) => inputAmount((raw * BigInt(p)) / 100n, d);
  const safeMax = (room: number) => {
    const most = floor2(room);
    return (
      <button type="button" className="linkish" disabled={busy || most <= 0} onClick={() => setAmt(most.toFixed(2))}>
        {t("borrow.safeMax", { amount: usdN(most) })}
      </button>
    );
  };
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
      {tr(label)}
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
      {mode === "lev" && steps.length > 1 && (
        <AssetTabs
          label="How much to loop"
          tabs={steps.map((l) => [String(l), `${l / 10_000}x`] as const)}
          on={String(lev)}
          disabled={busy}
          onChange={(x) => setLev(Number(x))}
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
            right={balance}
          >
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel label="Deposit" unit="$" value={spendN > 0 ? spendN.toFixed(2) : ""}>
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
              {buyPreview.debtAfter > 0 && Number.isFinite(buyPreview.h) && buyPreview.h > 1 && <AssetLines rows={[["Liquidation at", `−${((1 - 1 / buyPreview.h) * 100).toFixed(1)}%`]]} />}
            </div>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                wait(
                  !(spendN > 0) || amtRaw < 0n ? "Enter an amount" : spendN < MIN_PORT_USDC ? `Minimum is $${MIN_PORT_USDC}` : spendN > MAX_PORT_USDC ? `Maximum is $${MAX_PORT_USDC}` : usdc !== undefined && spendRaw > usdc ? "Not enough USDC" : amtRaw > 0n && !!buyPreview && buyPreview.h < minHealthNow() ? tooLow(buyPreview?.h) : undefined,
                ) ?? (amtRaw > 0n ? `Buy ${bought} and borrow ${usdN(Number(amtRaw) / 1e6)}` : `Buy ${bought} and deposit`),
                spendRaw < 0n || amtRaw < 0n || spendN < MIN_PORT_USDC || spendN > MAX_PORT_USDC || (usdc !== undefined && spendRaw > usdc) || (amtRaw > 0n && !!buyPreview && buyPreview.h < minHealthNow()) || !b.builderCodeConfigured,
                () => b.buyAndBorrow({ stock: basket ? undefined : sym, basketId: basket ? "big7" : undefined, spend: spendRaw, amount: amtRaw, slippageBps: BUY_SLIPPAGE_BPS, attestNonUS: attest }),
              )}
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
            right={balance}
          >
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel
            label="Your position"
            value={levPreview && row && row.price > 0 ? (levPreview.size / row.price).toLocaleString("en-US", { maximumSignificantDigits: 4 }) : ""}
            foot={levPreview ? usdN(levPreview.size) : undefined}
          >
            {stockButton}
          </AssetPanel>
          <AssetLines
            rows={[
              ...(steps.length === 1 ? ([["Leverage", `${lev / 10_000}x`]] as [string, string][]) : []),
              ["USDC borrowed", levPreview ? usdN(levPreview.debt) : "$0.00"],
              ["Borrow APY", b.market ? pct(b.market.borrowApy) : "…"],
              ...(FEE_WALLET ? ([[`Fee, ${Number(LEVERAGE_FEE_BPS) / 100}% of the position`, levPreview ? usdN(levPreview.fee) : "$0.00"]] as [string, string][]) : []),
            ]}
          />
          {levPreview && (
            <div className="ax-body">
              <HealthBar h={levPreview.h} />
              {row && Number.isFinite(levPreview.h) && levPreview.h > 1 && <AssetLines rows={[["Liquidation price", usdN(row.price / levPreview.h)]]} />}
            </div>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                !STOCK_LOOP
                  ? "Loop is switching on soon"
                  : (wait(
                      !lev
                        ? `${sym} can't be looped right now`
                        : !levPreview
                        ? "Enter an amount"
                        : levPreview.m < 3 || !levPreview.firstOk || !levPreview.debtOk
                          ? "Amount is too small"
                          : levPreview.m > MAX_PORT_USDC
                            ? `Maximum is $${MAX_PORT_USDC}`
                            : usdc !== undefined && marginRaw > usdc
                              ? "Not enough USDC"
                              : levPreview.h < minHealthNow()
                                ? tooLow(levPreview.h)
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
              <div style={{ fontSize: 14 }}>{tr("Loan")}{" "}<b className="num">{usdN(b.acct.debtUsd)}</b>
              </div>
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
                {busy && closing ? (tr(b.step) ?? tr("Working…")) : tr(`Close position with ${sym}`)}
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
            right={address && <>{tr.rich("Balance {0}", row ? qty(row.wallet) : "…")}</>}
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
              ["Borrow APY", b.market ? pct(b.market.borrowApy) : "…"],
              ...(row && preview && preview.debtAfter > 0 && preview.liq > 0 ? ([["Liquidation price", usdN(preview.liq)]] as [string, string][]) : []),
            ]}
          />
          <VaultBorrowNote address={address} />
          {row && preview && preview.debtAfter > 0 && (
            <div className="ax-body">
              <HealthBar h={preview.h} />
            </div>
          )}
          {LOAN_GUARD && amtRaw > 0n && (
            <label className="ax-check">
              <input type="checkbox" checked={guardOn} onChange={(e) => setGuardOn(e.target.checked)} disabled={busy} />
              <span>{tr.rich("Keep {0} in Loan Guard", usdN(Number((amtRaw * GUARD_SHARE_BPS) / 10_000n) / 1e6))}</span>
            </label>
          )}
          <Eligibility ok={attest} onChange={setAttest} />
          {!address
            ? connect
            : cta(
                wait(cf <= 0 && row ? `${sym} isn't accepted right now` : depRaw < 0n || amtRaw < 0n || (depRaw === 0n && amtRaw === 0n) ? "Enter an amount" : row && depRaw > row.wallet ? `Not enough ${sym}` : amtRaw > 0n && !!preview && preview.h < minHealthNow() ? tooLow(preview?.h) : undefined) ??
                  (amtRaw > 0n ? `${depRaw > 0n ? "Deposit and borrow" : "Borrow"} ${usdN(Number(amtRaw) / 1e6)}` : "Deposit"),
                depRaw < 0n || amtRaw < 0n || (depRaw === 0n && amtRaw === 0n) || (!!row && depRaw > row.wallet) || (cf <= 0 && depRaw > 0n) || (amtRaw > 0n && !!preview && preview.h < minHealthNow()) || !b.builderCodeConfigured,
                () => {
                  if (row) b.borrow(row, depRaw, amtRaw, attest, LOAN_GUARD && guardOn ? (amtRaw * GUARD_SHARE_BPS) / 10_000n : 0n);
                },
              )}
        </>
      )}

      {src === "repay" && row && b.acct && address && (
        <>
          <AssetPanel label="You repay" value={b.acct.debtRaw > 0n ? (Number(b.acct.debtRaw) / 1e6).toFixed(2) : ""} right={balance}>
            {usdcButton}
          </AssetPanel>
          <AssetArrow />
          <AssetPanel label="You get back" value={row.supplied > 0n ? qty(row.supplied) : ""} foot={row.supplied > 0n ? usdN((Number(row.supplied) / 1e8) * row.price) : undefined}>
            {stockButton}
          </AssetPanel>
          <AssetLines rows={[["Health factor", Number.isFinite(b.acct.health) ? b.acct.health.toFixed(2) : "∞"]]} />
          <Eligibility ok={attest} onChange={setAttest} />
          {b.acct.debtRaw > 0n || row.supplied > 0n ? (
            cta(
              wait() ?? (b.acct.debtRaw > 0n ? (row.supplied > 0n ? `Repay and withdraw ${sym}` : `Repay ${usdN(Number(b.acct.debtRaw) / 1e6)}`) : `Withdraw ${sym}`),
              false,
              () => b.repayAndWithdraw(row, attest),
            )
          ) : (
            <button type="button" className="btn btn-blue ax-cta" disabled>{tr.rich("No {0} deposited", sym)}</button>
          )}
          {b.acct.debtRaw > 0n && row.supplied > 0n && row.usingAsCollateral && canLoop(sym) && (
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
              {busy && closing ? (tr(b.step) ?? tr("Working…")) : tr(`No USDC? Repay with ${sym}`)}
            </button>
          )}
        </>
      )}

      <SignSteps step={busy ? b.step : undefined} />
      {b.loadError && (
        <p className="err" role="alert">{tr.rich("Couldn't load the market: {0}", b.loadError)}</p>
      )}
      <Result b={b} />
    </section>
  );
}
