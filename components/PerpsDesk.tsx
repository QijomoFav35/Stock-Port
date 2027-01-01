"use client";
/**
 * Stock perps. The layout and the words are the ones perps traders know from Hyperliquid, Phantom and OpenSea:
 * market bar, chart, order form (Market / Limit, Buy / Long, Sell / Short, Size, TP/SL), then Positions and Open Orders.
 */
import { companyName } from "@/lib/companies";
import { Suspense, lazy, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, useWalletClient } from "wagmi";
import AmountInput from "@/components/AmountInput";
import { AssetLines, AssetLogo, AssetQuick, AssetRow, AssetSheet, AssetTabs } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import Eligibility, { useEligible } from "@/components/Eligibility";
import GeoBlocked from "@/components/GeoBlocked";
import SharePnl, { type Shared } from "@/components/SharePnl";
import Success from "@/components/Success";
import { usePerps } from "@/hooks/usePerps";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import { MAX_PORT_USDC } from "@/lib/constants";
import { usd } from "@/lib/format";
import PerpsStill from "@/components/PerpsStill";
import type { ChartLine } from "@/components/PerpsChart";
import type { Candle } from "@/lib/perpMarkets";
import { useMarks } from "@/lib/perpStream";
import { perpStats, type PerpTrade } from "@/lib/perpTrades";
import { stockColors, textOn } from "@/lib/stockColors";
import { PERP_SYMBOLS, PERPS_FEE_PCT, PERPS_TERMS, SLIPPAGE_PCT, appFee, liquidationPrice, perpTicker, pnl, triggerError, type PerpMarket, type PerpPosition, type PerpSide } from "@/lib/perps";
import Glide from "@/components/Glide";
import { useTr } from "@/components/LangProvider";
import { BoneBox, BoneRows } from "@/components/Skeleton";

const chart = () => import("@/components/PerpsChart");
if (typeof window !== "undefined") void chart().catch(() => {}); // asked for at once, not after the page has started up
const PerpsChart = lazy(chart);

const num = (v: string) => (v.trim() ? Number(v) : undefined);
const sign = (n: number) => (n < 0 ? "−" : "+");
const signed = (n: number) => `${sign(n)}${usd(Math.abs(n))}`;
const pct = (n: number, d = 2) => `${sign(n)}${Math.abs(n).toFixed(d)}%`;
const tone = (n: number | undefined) => (n === undefined || n === 0 ? "" : n > 0 ? "px-up" : "px-down");
const qty = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 5 });
const market = (symbol: string) => `${perpTicker(symbol)}-USDC`;
const change = (m: PerpMarket, price?: number) => (price && m.before ? ((price - m.before) / m.before) * 100 : undefined);
const opensAt = (m: PerpMarket) => (m.nextOpen ? `Opens ${new Date(m.nextOpen * 1000).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })}` : "Market closed");

function Field({ label, value, onChange, disabled, right, id }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; right?: ReactNode; id?: string }) {
  const tr = useTr();
  return (
    <label className="px-field">
      <span>{tr(label)}</span>
      <AmountInput id={id} className="num" placeholder="0" value={value} disabled={disabled} onValue={onChange} />
      {tr(right)}
    </label>
  );
}
function Slider({ label, value, min = 0, max, onChange, disabled }: { label: string; value: number; min?: number; max: number; onChange: (n: number) => void; disabled?: boolean }) {
  const tr = useTr();
  return (
    <input type="range" className="px-slider" aria-label={tr(label)} min={min} max={max} step={1} value={value} disabled={disabled} style={{ ["--at" as string]: `${max > min ? ((value - min) / (max - min)) * 100 : 0}%` }} onChange={(e) => onChange(Number(e.target.value))} />
  );
}
const ShareIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M8 10V2m0 0L5 5m3-3 3 3M3 9v4h10V9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const when = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function Stat({ label, children }: { label: string; children: ReactNode }) {
  const tr = useTr();
  return (
    <div className="px-stat">
      <span>{tr(label)}</span>
      <b className="num">{children}</b>
    </div>
  );
}

/** Until the chart has loaded, the same candles as a drawing that is already in the page. */
function ChartBox({ still, children }: { still?: Candle[]; children: ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let dead = false;
    void chart().then(() => !dead && setOn(true), () => !dead && setOn(true));
    return () => {
      dead = true;
    };
  }, []);
  return on ? <Suspense fallback={<PerpsStill rows={still} />}>{children}</Suspense> : <PerpsStill rows={still} />;
}

/** Positions, orders or trades on their way. */
const Waiting = () => (
  <div className="px-wait">
    <BoneBox label="Loading…">
      <BoneRows n={3} button />
    </BoneBox>
  </div>
);

export default function PerpsDesk({ geoBlocked, initial, first, candles }: { geoBlocked: boolean; initial?: string; first: PerpMarket[]; candles?: Candle[] }) {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const [markets, setMarkets] = useState(first);
  const p = usePerps(walletClient, address, markets);
  const usdc = useUsdcBalance(address, p.busy);
  const [attest, setAttest] = useEligible();
  // The address names the market, so a refresh, Back or a shared link opens the same one.
  const inUrl = useSearchParams().get("stock")?.toLowerCase();
  const [sym, setSym] = useState<string>(PERP_SYMBOLS.find((s) => s.toLowerCase() === inUrl) ?? initial ?? "NVDAc");
  const show = (symbol: string) => {
    setSym(symbol);
    const u = new URL(window.location.href);
    u.searchParams.set("stock", symbol);
    window.history.replaceState(null, "", u);
  };
  const [type, setType] = useState<"market" | "limit">("market");
  const [side, setSide] = useState<PerpSide>("long");
  const [wantLev, setLev] = useState(2);
  const [size, setSize] = useState("");
  const [inUsd, setInUsd] = useState(true);
  /** Someone asked for a conversion while there was no price. */
  const [noPrice, setNoPrice] = useState(false);
  const [limit, setLimit] = useState("");
  const [useTpSl, setUseTpSl] = useState(false);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [tab, setTab] = useState<"positions" | "orders" | "history">("positions");
  const [find, setFind] = useState("");
  const [sharing, setSharing] = useState<{ of: Shared; title?: string }>();
  const [open, setOpen] = useState<"markets" | "leverage">();
  const [closing, setClosing] = useState<PerpPosition>();
  const [editing, setEditing] = useState<PerpPosition>();
  /** Which button started the running job, so only that one shows its steps. */
  const [job, setJob] = useState("");

  useEffect(() => {
    let dead = false;
    const read = () =>
      document.visibilityState === "visible" &&
      fetch("/api/perps")
        .then((r) => (r.ok ? r.json() : undefined))
        .then((d) => d?.markets?.length && !dead && setMarkets(d.markets))
        .catch(() => {});
    if (!first.length) read();
    const t = setInterval(read, markets.length ? 30_000 : 5_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [first.length, markets.length]);
  // A filled order empties the form, so a second tap can't place it again.
  const { done, closed, clearClosed } = p;
  // A close made here opens its card, as on other exchanges. It opens once and stays shut after that.
  useEffect(() => {
    if (!closed) return;
    setSharing({ of: { trade: closed }, title: "Position closed" });
    clearClosed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closed]);
  useEffect(() => {
    if (!done) return;
    setSize("");
  }, [done]);

  const m = markets.find((x) => x.symbol === sym);
  const { markOf, isLive } = useMarks(markets, [m?.symbol ?? "", ...(p.positions ?? []).map((x) => x.symbol)]);
  if (geoBlocked) return <GeoBlocked what="Perps trading" note="You can still see prices and insights." />;
  if (!markets.length) return <section className="card pad px-empty">{tr("Loading markets…")}</section>;
  // Never another stock in its place: someone could trade the wrong one.
  if (!m)
    return (
      <section className="card pad px-empty">
        <p style={{ margin: "0 0 14px" }}>{tr.rich("{0} isn't available right now", market(sym))}</p>
        <button type="button" className="btn btn-blue" onClick={() => show(markets[0].symbol)}>{tr.rich("Open {0}", market(markets[0].symbol))}</button>
      </section>
    );

  const name = perpTicker(m.symbol);
  const mark = markOf(m.symbol);
  const day = change(m, mark);
  const lev = Math.min(Math.max(wantLev, m.minLev), m.maxLev);
  // A half-typed number ("." or "0,") is no number yet, and nothing below may turn NaN or Infinity into an order.
  const limitN = num(limit) || undefined;
  const ref = type === "limit" ? limitN : mark;
  const typed = num(size) || 0;
  const value = Math.min((inUsd ? typed : typed * (ref ?? 0)) || 0, 1e12);
  // Cut to USDC's six decimals, so the order never asks for more than what is checked here.
  const margin = Math.floor((value / lev) * 1e6) / 1e6;
  const raw = BigInt(Math.round(margin * 1e6));
  const fee = type === "market" ? appFee(value) : 0;
  const feeRaw = BigInt(Math.ceil(fee * 1e6));
  const balance = usdc === undefined ? undefined : Number(usdc) / 1e6;
  const most = Math.min(balance === undefined ? 0 : balance / (1 + (type === "market" ? appFee(lev) : 0)), MAX_PORT_USDC) * lev;
  /** The slider follows the order, whatever changed it: typing, price, balance or order type. */
  const part = most > 0 && value > 0 ? Math.min(100, Math.round((value / most) * 100)) : 0;
  const mine = (p.positions ?? []).filter((x) => x.pair === m.pair);
  const lines: ChartLine[] = mine.flatMap((x) => [
    { label: "Entry", price: x.entry, color: "#4d7cff" },
    { label: "Liq.", price: x.liq, color: "#dc2626" },
    ...(x.tp ? [{ label: "TP", price: x.tp, color: "#16a34a" }] : []),
    ...(x.sl ? [{ label: "SL", price: x.sl, color: "#b45309" }] : []),
  ]);
  const held = mine.reduce((s, x) => s + ((x.margin * x.lev) / x.entry) * (x.side === "long" ? 1 : -1), 0);
  const [tpN, slN] = useTpSl ? [num(tp), num(sl)] : [undefined, undefined];
  const wrong = ref ? triggerError(ref, side, lev, tpN, slN) : undefined;
  const ready = p.isReady(raw > 0n ? raw : 1n, feeRaw);
  const problem = !m.open
    ? opensAt(m)
    : m.closeOnly
    ? "New positions are paused"
    : mine.length >= m.maxTrades
    ? "Close a position in this market first"
    : type === "limit" && !(limitN! > 0)
      ? "Enter a limit price"
      : !(value > 0)
        ? "Enter a size"
        : !Number.isFinite(value) || !mark
          ? "Loading…"
          : !isLive(m.symbol)
          ? "Waiting for a live price"
          : value < m.minSize
            ? `Minimum order is ${usd(m.minSize)}`
            : margin > MAX_PORT_USDC
              ? `Maximum margin is $${MAX_PORT_USDC}`
              : value > m.room
                ? "Not enough liquidity"
                : usdc !== undefined && raw + feeRaw > usdc
                  ? "Insufficient balance"
                  : type === "limit" && (side === "long" ? limitN! >= mark : limitN! <= mark)
                    ? `Limit price must be ${side === "long" ? "below" : "above"} mark`
                    : useTpSl && tpN === undefined && slN === undefined
                      ? "Enter a TP or SL price"
                      : (wrong ?? (!attest ? "Tick the box above to continue" : ready === undefined ? "Loading…" : undefined));

  /** The slider: a share of the most this wallet can open at this leverage. */
  const pick = (n: number) => {
    if (!inUsd && !ref) return setNoPrice(true);
    const v = Math.floor(((most * n) / 100) * 100) / 100;
    setSize(v > 0 ? (inUsd ? String(v) : ref ? String(Number((v / ref).toFixed(5))) : "") : "");
  };
  const run = (id: string, f: () => Promise<void>) => {
    setJob(id);
    void f();
  };
  const label = (id: string, text: string) => (p.busy && job === id ? (p.step ?? "Working…") : text);
  const positions = p.positions ?? [];
  const [c1, c2] = stockColors(m.symbol);
  const on = textOn(c1);
  const orders = p.orders ?? [];
  const trades = p.trades?.list ?? [];
  const stats = perpStats(trades);
  const open_ = positions.reduce((s, x) => s + (markOf(x.symbol) ? pnl(x, markOf(x.symbol)!) : 0), 0);
  const choose = (x: PerpMarket) => {
    void chart().then((c) => c.prefetchChart(x.symbol, x.feed));
    show(x.symbol);
    setSize("");
    setLimit("");
    setNoPrice(false);
    setTp("");
    setSl("");
    setOpen(undefined);
    setFind("");
  };
  const movers = [...markets].sort((a, b) => Math.abs(change(b, b.price) ?? 0) - Math.abs(change(a, a.price) ?? 0));
  const found = markets.filter((x) => `${perpTicker(x.symbol)} ${x.symbol} ${companyName(x.symbol)}`.toLowerCase().includes(find.trim().toLowerCase()));

  return (
    <div className="px" style={{ "--c1": c1, "--c2": c2, "--on": on, "--shade": on === "#ffffff" ? "rgba(0, 0, 0, 0.22)" : "rgba(255, 255, 255, 0.34)" } as CSSProperties}>
      <div className="px-glow" aria-hidden="true" />
      {open === "markets" && (
        <AssetSheet title="Markets" onClose={() => (setOpen(undefined), setFind(""))}>
          <input className="px-find" type="search" placeholder={tr("Search")} aria-label={tr("Search markets")} value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="ax-list">
            {!found.length && <p className="px-empty">{tr("No market found")}</p>}
            {found.map((x) => {
              const d = change(x, x.price);
              return (
                <AssetRow
                  key={x.symbol}
                  logo={<AssetLogo symbol={x.symbol} size={36} />}
                  title={market(x.symbol)}
                  sub={x.open ? `${x.maxLev}x` : opensAt(x)}
                  right={x.price ? usd(x.price) : "…"}
                  rightSub={d === undefined ? undefined : pct(d)}
                  on={x.symbol === m.symbol}
                  onClick={() => choose(x)}
                />
              );
            })}
          </div>
        </AssetSheet>
      )}
      {open === "leverage" && <LeverageSheet market={m} name={name} now={lev} onClose={() => setOpen(undefined)} onConfirm={(l) => (setLev(l), setSize(""), setOpen(undefined))} />}
      {editing && (
        <TpSlSheet
          p={editing}
          mark={markOf(editing.symbol)}
          onClose={() => setEditing(undefined)}
          onConfirm={(a, b) => {
            run(`t${editing.id}`, () => p.setTriggers(editing, a, b));
            setEditing(undefined);
          }}
        />
      )}
      {closing && (
        <AssetSheet title="Market Close" onClose={() => setClosing(undefined)}>
          <AssetLines
            rows={[
              ["Market", market(closing.symbol)],
              ["Size", `${qty((closing.margin * closing.lev) / closing.entry)} ${perpTicker(closing.symbol)}`],
              ["Mark Price", usd(markOf(closing.symbol) ?? 0)],
              ["Est. PNL", signed(pnl(closing, markOf(closing.symbol) ?? closing.entry))],
              ...(p.feePct ? ([["Fees", usd(appFee(closing.margin * closing.lev))]] as [string, string][]) : []),
            ]}
          />
          <button
            type="button"
            className="btn btn-blue ax-cta"
            style={{ flex: "none" }}
            onClick={() => {
              run(`c${closing.id}`, () => p.close(closing));
              setClosing(undefined);
            }}
          >{tr("Market Close")}</button>
        </AssetSheet>
      )}

      {sharing && <SharePnl of={sharing.of} title={sharing.title} onClose={() => setSharing(undefined)} />}

      <div className="px-movers" role="group" aria-label={tr("Markets by change")}>
        {movers.map((x) => {
          const d = change(x, x.price);
          return (
            <button key={x.symbol} type="button" aria-pressed={x.symbol === m.symbol} onClick={() => choose(x)}>
              <AssetLogo symbol={x.symbol} size={20} />
              <b>{tr(perpTicker(x.symbol))}</b>
              <span className={`num ${tone(d)}`}>{d === undefined ? "…" : pct(d)}</span>
            </button>
          );
        })}
      </div>

      <section className="card px-bar">
        <button type="button" className="px-market" onClick={() => setOpen("markets")} aria-haspopup="dialog" aria-label={tr(`${market(m.symbol)}. Change market`)}>
          <AssetLogo symbol={m.symbol} size={30} />
          <b>{tr(market(m.symbol))}</b>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="px-tag">{m.maxLev}x</span>
          {!m.open && <span className="px-tag">{tr("Closed")}</span>}
        </button>
        <div className="px-stats">
          <Stat label="Mark">{mark ? usd(mark) : "…"}</Stat>
          <Stat label={m.open ? "24h Change" : "Last Session"}>
            {day === undefined ? "…" : tr(`${day < 0 ? "▼" : "▲"} ${pct(day)}`)}
          </Stat>
          <Stat label="Open Interest">{usd(m.interest)}</Stat>
          <Stat label="Funding / 1h">
            {pct(m.hourlyLong, 4)}
          </Stat>
        </div>
      </section>

      <section className="card px-graph">
        <ChartBox key="chart" still={m.symbol === (initial ?? "NVDAc") ? candles : undefined}>
          <PerpsChart symbol={m.symbol} feed={m.feed} name={name} price={mark} lines={lines} first={m.symbol === (initial ?? "NVDAc") ? candles : undefined} />
        </ChartBox>
      </section>

      <section className="card px-form">
        <div className="px-two">
          <span className="px-pill">{tr("Isolated")}</span>
          <button type="button" className="px-pill" disabled={p.busy} onClick={() => setOpen("leverage")} aria-haspopup="dialog" aria-label={tr(`Leverage ${lev}x. Change`)}>
            {lev}x
          </button>
        </div>
        <div role="tablist" aria-label={tr("Order type")} className="px-types">
          <Glide id="order" />
          {(["market", "limit"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={type === k} disabled={p.busy} onClick={() => setType(k)}>
              {k === "market" ? tr("Market") : tr("Limit")}
            </button>
          ))}
        </div>
        <div role="radiogroup" aria-label={tr("Side")} className="px-sides">
          <button type="button" role="radio" aria-checked={side === "long"} disabled={p.busy} className="px-long" onClick={() => setSide("long")}>{tr("Buy / Long")}</button>
          <button type="button" role="radio" aria-checked={side === "short"} disabled={p.busy} className="px-short" onClick={() => setSide("short")}>{tr("Sell / Short")}</button>
        </div>
        <AssetLines
          rows={[
            ["Available to Trade", address ? (balance === undefined ? "…" : `${balance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`) : "0.00 USDC"],
            ["Current Position", `${qty(held)} ${name}`],
          ]}
        />
        {type === "limit" && (
          <Field
            label="Price (USDC)"
            value={limit}
            onChange={setLimit}
            disabled={p.busy}
            right={
              <button type="button" className="px-unit" disabled={!mark || p.busy} onClick={() => mark && setLimit(((side === "long" ? Math.floor(mark * 99.95) : Math.ceil(mark * 100.05)) / 100).toFixed(2))}>{tr("Near mark")}</button>
            }
          />
        )}
        <Field
          label="Size"
          value={size}
          onChange={setSize}
          disabled={p.busy}
          right={
            <button
              type="button"
              className="px-unit"
              disabled={p.busy}
              aria-label={tr(`Size in ${inUsd ? "USDC" : name}. Change`)}
              onClick={() => {
                // Without a price there is nothing to convert with. The size stays as it is, and $100 never turns into 100 shares.
                if (!ref && typed > 0) return setNoPrice(true);
                setSize(ref && typed > 0 ? (inUsd ? String(Number((typed / ref).toFixed(5))) : (typed * ref).toFixed(2)) : "");
                setInUsd(!inUsd);
              }}
            >
              {inUsd ? tr("USDC") : tr(name)}
            </button>
          }
        />
        {noPrice && !ref && (
          <p className="err" role="status" style={{ margin: 0 }}>
            {tr(type === "limit" ? "Enter a limit price" : "Waiting for a live price")}
          </p>
        )}
        <div className="px-slide">
          <Slider label="Share of available balance" value={part} max={100} onChange={pick} disabled={p.busy || most <= 0} />
          <span className="num">{part}%</span>
        </div>
        <div className="px-quick">
          <AssetQuick onPick={pick} disabled={p.busy || most <= 0} />
        </div>
        <label className="ax-check px-check">
          <input type="checkbox" checked={useTpSl} disabled={p.busy} onChange={(e) => setUseTpSl(e.target.checked)} />
          <span>{tr("Take Profit / Stop Loss")}</span>
        </label>
        {useTpSl && (
          <div className="px-two">
            <Field label="TP Price" value={tp} onChange={setTp} disabled={p.busy} />
            <Field label="SL Price" value={sl} onChange={setSl} disabled={p.busy} />
          </div>
        )}
        {wrong && (!address || problem !== wrong) && (
          <p className="err" role="status" style={{ margin: 0 }}>
            {tr(wrong)}
          </p>
        )}
        <Eligibility ok={attest} onChange={setAttest} />
        {!address ? (
          <div style={{ padding: "8px 0" }}>
            <ConnectPrompt text="Connect your wallet to trade." />
          </div>
        ) : (
          <button
            type="button"
            aria-busy={(p.busy && job === "order") || undefined}
            className="btn btn-blue ax-cta"
            disabled={p.busy || !!problem || !p.builderCodeConfigured}
            onClick={() => run("order", () => (ready ? p.open(m, { side, margin: margin.toFixed(6), lev, limit: type === "limit" ? limitN : undefined, tp: tpN, sl: slN }) : p.setup(raw, feeRaw)))}
          >
            {tr(label("order", problem ?? (ready ? "Place Order" : p.live ? "Approve USDC" : "Enable Trading")))}
          </button>
        )}
        {address && !problem && ready === false && !p.live && (
          <p className="px-note">{tr("By enabling trading you accept")}{" "}
            <a href={PERPS_TERMS} target="_blank" rel="noreferrer">{tr("Veranta's terms")}</a>
          </p>
        )}
        {p.error && (
          <p className="err" role="alert">
            {tr(p.error)}
          </p>
        )}
        <AssetLines
          rows={[
            ["Liquidation Price", value > 0 && ref ? usd(liquidationPrice(ref, lev, side)) : "N/A"],
            ["Order Value", value > 0 ? usd(value) : "N/A"],
            ["Margin Required", value > 0 ? usd(margin) : "N/A"],
            ...(type === "market" ? ([["Slippage", `Est: ${m.spread}% / Max: ${SLIPPAGE_PCT}%`]] as [string, string][]) : []),
            ...(p.feePct ? ([["Fees", type === "limit" ? "0%" : value > 0 ? `${usd(fee)} (${PERPS_FEE_PCT}%)` : `${PERPS_FEE_PCT}%`]] as [string, string][]) : []),
          ]}
        />
        {p.done && <Success kind={p.done.kind} chips={[`${p.done.side === "long" ? "Long" : "Short"} ${perpTicker(p.done.symbol)}`]} />}
      </section>

      <section className="card px-book">
        <div className="px-tabs">
          <AssetTabs
            label="Account"
            tabs={[
              ["positions", `Positions${positions.length ? ` (${positions.length})` : ""}`],
              ["orders", `Open Orders${orders.length ? ` (${orders.length})` : ""}`],
              ["history", "Trade History"],
            ]}
            on={tab}
            onChange={setTab}
          />
          {address && p.live && (
            <button type="button" className="linkish" disabled={p.busy} onClick={() => run("off", p.turnOff)}>
              {tr(label("off", "Disable Trading"))}
            </button>
          )}
        </div>
        {tab === "positions" ? (
          !positions.length ? (
            address && p.positions === undefined ? <Waiting /> : <p className="px-empty">{tr("No open positions yet")}</p>
          ) : (
            <table className="px-table">
              <thead>
                <tr>
                  {["Market", "Size", "Position Value", "Entry Price", "Mark Price", "PNL (ROE %)", "Liq. Price", "Margin", "Funding", "TP/SL", "Close"].map((h) => (
                    <th key={h}>{tr(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {positions.map((x) => {
                  const now = markOf(x.symbol);
                  const gain = now ? pnl(x, now) : undefined;
                  const amount = (x.margin * x.lev) / x.entry;
                  const shut = markets.find((k) => k.pair === x.pair)?.open === false;
                  return (
                    <tr key={x.id}>
                      <td data-label={tr("Market")}>
                        <span className="px-name">
                          <AssetLogo symbol={x.symbol} size={24} />
                          <b>{tr(perpTicker(x.symbol))}</b>
                          <span className={x.side === "long" ? "px-up" : "px-down"}>
                            {x.side === "long" ? tr("Long") : tr("Short")} {Number(x.lev.toFixed(1))}x
                          </span>
                        </span>
                      </td>
                      <td data-label={tr("Size")} className={x.side === "long" ? "px-up" : "px-down"}>
                        {tr(qty(amount))} {tr(perpTicker(x.symbol))}
                      </td>
                      <td data-label={tr("Position Value")}>{now ? usd(amount * now) : "…"}</td>
                      <td data-label={tr("Entry Price")}>{usd(x.entry)}</td>
                      <td data-label={tr("Mark Price")}>{now ? usd(now) : "…"}</td>
                      <td data-label={tr("PNL (ROE %)")} className={tone(gain)}>
                        <span className="px-gain">
                          {gain === undefined ? "…" : tr(`${signed(gain)} (${pct((gain / x.margin) * 100, 1)})`)}
                          <button type="button" className="px-share" aria-label={tr(`Share PNL of ${perpTicker(x.symbol)}`)} title={tr("Share PNL")} onClick={() => address && setSharing({ of: { position: x, who: address } })}>
                            <ShareIcon />
                          </button>
                        </span>
                      </td>
                      <td data-label={tr("Liq. Price")}>{usd(x.liq)}</td>
                      <td data-label={tr("Margin")}>{tr.rich("{0} (Isolated)", usd(x.margin))}</td>
                      <td data-label={tr("Funding")}>{signed(-x.cost)}</td>
                      <td data-label={tr("TP/SL")}>
                        <button type="button" className="linkish" disabled={p.busy || !p.live} onClick={() => setEditing(x)} aria-label={tr(`Edit take profit and stop loss for ${perpTicker(x.symbol)}`)}>
                          {tr(label(`t${x.id}`, `${x.tp ? usd(x.tp) : "--"} / ${x.sl ? usd(x.sl) : "--"}`))}
                        </button>
                      </td>
                      <td data-label={tr("Close")}>
                        <button type="button" className="linkish" disabled={p.busy || shut} onClick={() => (p.live ? setClosing(x) : run(`c${x.id}`, () => p.setup(0n, 0n)))}>
                          {tr(label(`c${x.id}`, shut ? "Market closed" : p.live ? "Market" : "Enable Trading"))}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : tab === "history" ? (
          !trades.length ? (
            address && !p.trades ? <Waiting /> : <p className="px-empty">{tr("No closed trades yet")}</p>
          ) : (
            <>
              <div className="px-stats px-sums">
                <Stat label={p.trades?.more ? "Realized PNL, last 100" : "Realized PNL"}>
                  <span className={tone(stats.pnl)}>{signed(stats.pnl)}</span>
                </Stat>
                {positions.length > 0 && (
                  <Stat label="Unrealized PNL">
                    <span className={tone(open_)}>{signed(open_)}</span>
                  </Stat>
                )}
                <Stat label="Win Rate">{stats.winRate.toFixed(0)}%</Stat>
                <Stat label="Volume">{usd(stats.volume)}</Stat>
                <Stat label="Trades">{stats.count}</Stat>
              </div>
              <HistoryTable trades={trades} onShare={(t) => setSharing({ of: { trade: t } })} />
            </>
          )
        ) : !orders.length ? (
          address && p.orders === undefined ? <Waiting /> : <p className="px-empty">{tr("No open orders yet")}</p>
        ) : (
          <table className="px-table">
            <thead>
              <tr>
                {["Market", "Type", "Direction", "Size", "Order Value", "Price", "Margin", "Cancel"].map((h) => (
                  <th key={h}>{tr(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td data-label={tr("Market")}>
                    <span className="px-name">
                      <AssetLogo symbol={o.symbol} size={24} />
                      <b>{tr(perpTicker(o.symbol))}</b>
                    </span>
                  </td>
                  <td data-label={tr("Type")}>{tr("Limit")}</td>
                  <td data-label={tr("Direction")} className={o.side === "long" ? "px-up" : "px-down"}>
                    {o.side === "long" ? tr("Long") : tr("Short")}
                  </td>
                  <td data-label={tr("Size")}>
                    {tr(qty((o.margin * o.lev) / o.price))} {tr(perpTicker(o.symbol))}
                  </td>
                  <td data-label={tr("Order Value")}>{usd(o.margin * o.lev)}</td>
                  <td data-label={tr("Price")}>{usd(o.price)}</td>
                  <td data-label={tr("Margin")}>{usd(o.margin)}</td>
                  <td data-label={tr("Cancel")}>
                    <button type="button" className="linkish" disabled={p.busy} onClick={() => run(`o${o.id}`, () => (p.live ? p.cancel(o) : p.setup(0n, 0n)))}>
                      {tr(label(`o${o.id}`, p.live ? "Cancel" : "Enable Trading"))}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function HistoryTable({ trades, onShare }: { trades: PerpTrade[]; onShare: (t: PerpTrade) => void }) {
  const tr = useTr();
  const [shown, setShown] = useState(10);
  return (
    <>
      <table className="px-table">
        <thead>
          <tr>
            {["Time", "Market", "Size", "Entry Price", "Exit Price", "PNL (ROE %)", "Closed By", "Share"].map((h) => (
              <th key={h}>{tr(h)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trades.slice(0, shown).map((t) => (
            <tr key={t.id}>
              <td data-label={tr("Time")}>
                <a href={`https://basescan.org/tx/${t.id.slice(0, 66)}`} target="_blank" rel="noreferrer">
                  {when(t.closedAt)}
                </a>
              </td>
              <td data-label={tr("Market")}>
                <span className="px-name">
                  <AssetLogo symbol={t.symbol} size={24} />
                  <b>{tr(perpTicker(t.symbol))}</b>
                  <span className={t.side === "long" ? "px-up" : "px-down"}>
                    {t.side === "long" ? tr("Long") : tr("Short")} {Number(t.lev.toFixed(1))}x
                  </span>
                </span>
              </td>
              <td data-label={tr("Size")}>{usd(t.size)}</td>
              <td data-label={tr("Entry Price")}>{usd(t.entry)}</td>
              <td data-label={tr("Exit Price")}>{usd(t.exit)}</td>
              <td data-label={tr("PNL (ROE %)")} className={tone(t.pnl)}>
                {signed(t.pnl)} ({pct(t.roe, 1)})
              </td>
              <td data-label={tr("Closed By")}>{t.how === "Closed" ? (t.part ? tr("Partial close") : tr("Market close")) : tr(t.how)}</td>
              <td data-label={tr("Share")}>
                <button type="button" className="px-share" aria-label={tr(`Share PNL of ${perpTicker(t.symbol)}, ${when(t.closedAt)}`)} title={tr("Share PNL")} onClick={() => onShare(t)}>
                  <ShareIcon />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {trades.length > shown && (
        <button type="button" className="linkish px-more" onClick={() => setShown(shown + 20)}>{tr("Show more")}</button>
      )}
    </>
  );
}

function LeverageSheet({ market: m, name, now, onClose, onConfirm }: { market: PerpMarket; name: string; now: number; onClose: () => void; onConfirm: (l: number) => void }) {
  const tr = useTr();
  const [lev, setLev] = useState(now);
  return (
    <AssetSheet title="Adjust Leverage" onClose={onClose}>
      <div className="px-lev num">{lev}x</div>
      <Slider label="Leverage" min={m.minLev} max={m.maxLev} value={lev} onChange={setLev} />
      <p className="px-note">{tr.rich("The maximum leverage for {0} is {1}x. Higher leverage brings the liquidation price closer.", name, m.maxLev)}</p>
      <button type="button" className="btn btn-blue ax-cta" style={{ flex: "none" }} onClick={() => onConfirm(lev)}>{tr("Confirm")}</button>
    </AssetSheet>
  );
}

function TpSlSheet({ p, mark, onClose, onConfirm }: { p: PerpPosition; mark?: number; onClose: () => void; onConfirm: (tp?: number, sl?: number) => void }) {
  const tr = useTr();
  const [tp, setTp] = useState(p.tp ? p.tp.toFixed(2) : "");
  const [sl, setSl] = useState(p.sl ? p.sl.toFixed(2) : "");
  const bad = mark ? triggerError(mark, p.side, p.lev, num(tp), num(sl)) : "Loading…";
  return (
    <AssetSheet title="TP/SL for Position" onClose={onClose}>
      <AssetLines
        rows={[
          ["Market", market(p.symbol)],
          ["Entry Price", usd(p.entry)],
          ["Mark Price", mark ? usd(mark) : "…"],
        ]}
      />
      <Field label="TP Price" value={tp} onChange={setTp} />
      <Field label="SL Price" value={sl} onChange={setSl} />
      <button type="button" className="btn btn-blue ax-cta" style={{ flex: "none" }} disabled={!!bad} onClick={() => onConfirm(num(tp), num(sl))}>
        {tr(bad) ?? tr("Confirm")}
      </button>
    </AssetSheet>
  );
}
