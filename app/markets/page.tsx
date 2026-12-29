import { stockIcon } from "@/lib/stockIcons";
/**
 * /markets: every stock you can borrow against on Stock Port, browsable without a wallet.
 * Price and depth come from the Aerodrome pool our swaps use, NAV from Chainlink, terms from Aave V4.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import MarketTable from "@/components/MarketTable";
import Move from "@/components/Move";
import WatchStar from "@/components/WatchStar";
import { getDiscover } from "@/lib/discover";
import { sessionAt } from "@/lib/marketSession";
import { minHealthNow, STOCK_RESERVES } from "@/lib/aave";
import { aaveMarketsReadAt, getAaveMarkets, type AaveMarket } from "@/lib/aaveMarkets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import { keep } from "@/lib/fresh";
import { pegHealthToShow } from "@/lib/pegHealth";
import { PEG_LABEL, PEG_STYLE, type PegHealth } from "@/lib/peg";
import { getT } from "@/lib/i18nServer";
import { signedPct } from "@/lib/format";
import { corpActionStatuses, type CorpActionStatus } from "@/lib/corporateActions";
import { COMPANY } from "@/lib/companies";
import { UNIVERSE } from "@/lib/baskets";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Markets · Stock Port",
  description: "Every tokenized stock Stock Port trades on Base: live price, gap to the real share price, pool depth, and how much you can borrow per $100 where Aave allows it.",
};

const usd = (n?: number, d = 2) => (n === undefined || !Number.isFinite(n) ? "n/a" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const big = (n?: number) =>
  n === undefined || !Number.isFinite(n) ? "n/a" : "$" + (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : n.toFixed(0));
const corp = (a?: CorpActionStatus): { value: string; sub?: string } =>
  !a || a.state === "unknown"
    ? { value: "n/a" }
    : a.state === "paused"
      ? { value: "Halted", sub: "Buys and new loans off" }
      : a.state === "pending"
        ? { value: "Split due", sub: a.effectiveAt ? new Date(a.effectiveAt * 1000).toUTCString().slice(5, 22) + " UTC" : undefined }
        : { value: "None due", sub: a.multiplier ? `Multiplier ${a.multiplier.toFixed(4)}` : undefined };
/** "09:12 UTC" for today, "Dec 5, 21:00 UTC" for an older reading (a NAV held over the weekend). */
const when = (ms?: number) => {
  if (!ms || !Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  const hm = d.toISOString().slice(11, 16) + " UTC";
  return d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10)
    ? hm
    : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, ${hm}`;
};
const gap = (p?: PegHealth) => (p?.spreadPct === undefined ? "n/a" : signedPct(p.spreadPct, 2));

/** Corporate actions for the table, renewed every minute. Trade checks read live elsewhere. */
const corpForTable = (stocks: { symbol: string; token: `0x${string}` }[]) =>
  keep("corp", 60_000, 10 * 60_000, async () => {
    const value = await corpActionStatuses(stocks);
    if (value.every((v) => v.state === "unknown")) throw new Error("no corporate action data");
    return value;
  });

async function load() {
  const [tokens, aave] = await Promise.all([
    listTokenizedStocks().catch((): TokenizedStock[] => []),
    keep("aaveTable", 240_000, 15 * 60_000, getAaveMarkets).catch((): AaveMarket[] => []),
  ]);
  const onAave = (sym: string) => STOCK_RESERVES.some((r) => r.symbol === sym);
  // Every stock our baskets trade, borrowable on Aave or not.
  const listed = tokens.filter((t) => onAave(t.symbol) || (UNIVERSE as readonly string[]).includes(t.symbol));
  const [pegs, actions] = await Promise.all([
    pegHealthToShow(listed).catch((): PegHealth[] => []),
    corpForTable(listed.map((t) => ({ symbol: t.symbol, token: t.contract_address as `0x${string}` }))).catch((): CorpActionStatus[] => []),
  ]);
  const usdc = aave.find((m) => m.symbol === "USDC");
  const rows = STOCK_RESERVES.map((r) => {
    const t = tokens.find((x) => x.symbol === r.symbol);
    const m = aave.find((x) => x.reserveId === r.reserveId.toString());
    const peg = pegs.find((p) => p.symbol === r.symbol);
    const cf = m?.collateralFactor ?? r.collateralFactor;
    // No live terms from Aave: show launch values, say so, and never call the stock open on a guess.
    const action = actions.find((a) => a.symbol === r.symbol);
    // The address we trade and borrow with must be the one Coinbase lists. Unknown (API down) is not a mismatch.
    const mismatch = !!t && t.contract_address.toLowerCase() !== r.token.toLowerCase();
    return { token: r.token, mismatch, symbol: r.symbol, name: t?.name ?? r.symbol, icon: stockIcon(r.symbol) ?? t?.icon_url, peg, cf, live: !!m, collateral: m ? m.canUseAsCollateral && cf > 0 : true, onAave: true, action };
  });
  // Basket stocks with no Aave reserve: price, gap and depth only, no borrowing.
  const extra = UNIVERSE.filter((sym) => !onAave(sym)).flatMap((sym) => {
    const t = tokens.find((x) => x.symbol === sym);
    if (!t) return [];
    return [{
      token: t.contract_address as `0x${string}`,
      mismatch: false,
      symbol: sym,
      name: t.name ?? sym,
      icon: stockIcon(sym) ?? t.icon_url,
      peg: pegs.find((p) => p.symbol === sym),
      cf: 0,
      live: false,
      collateral: false,
      onAave: false,
      action: actions.find((a) => a.symbol === sym),
    }];
  });
  const all = [...rows, ...extra].sort((a, b) => (b.peg?.poolUsdc ?? 0) - (a.peg?.poolUsdc ?? 0));
  return { rows: all, borrowApy: usdc?.borrowApy, borrowable: usdc?.borrowable, aaveAt: usdc ? aaveMarketsReadAt() : undefined };
}

async function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  const tr = await getTr();
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 13, color: "var(--g60)" }}>{tr(label)}</div>
      <div className="num" style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
        {tr(value)}
      </div>
      {sub && <div style={{ fontSize: 12, color: "var(--g60)", marginTop: 2 }}>{tr(sub)}</div>}
    </div>
  );
}

export default async function MarketsPage() {
  const tr = await getTr();
  const [{ rows, borrowApy, borrowable, aaveAt }, t, feed] = await Promise.all([load(), getT(), getDiscover()]);
  const moves = new Map(feed.map((x) => [x.symbol, x.d1]));
  const open = sessionAt(Date.now()) === "open";
  // Stricter while the US market is closed, the same limit the Borrow page uses.
  const floor = minHealthNow();
  const dropToLiquidation = (1 - 1 / floor) * 100;
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="MKT"
          label={t("mkt.label")}
          title={
            <>
              {t("mkt.title1")}
            </>
          }
        />

        <MarketClock />

        <MarketTable
          period={open ? "Today" : "Last session"}
          head={
            <tr>
              <th scope="col">{tr("Stock")}</th>
              <th scope="col">{t("mkt.price")}</th>
              <th scope="col">{open ? tr("Today") : tr("Last session")}</th>
              <th scope="col" className="mkt-adv">{t("mkt.gap")}</th>
              <th scope="col" className="mkt-adv">{t("mkt.depth")}</th>
              <th scope="col" className="mkt-adv">{t("mkt.per100")}</th>
              <th scope="col" className="mkt-adv mkt-corp">{tr("Corporate actions")}</th>
              <th scope="col" className="mkt-act-head">{tr("Actions")}</th>
            </tr>
          }
          rows={rows.map((r) => {
            const style = PEG_STYLE[r.peg?.status ?? "unknown"];
            const action = corp(r.action);
            const d1 = moves.get(r.symbol);
            const row = (
              <tr key={r.symbol}>
                <th scope="row" className="mkt-stock">
                  <div className="mkt-stock-in">
                    <WatchStar symbol={r.symbol} />
                    {r.icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.icon} alt="" width={32} height={32} />
                    ) : (
                      <span className="mkt-noicon" />
                    )}
                    <span className="mkt-id">
                      <span className="mkt-sym">
                        {(UNIVERSE as readonly string[]).includes(r.symbol) ? (
                          <Link href={`/stocks/${r.symbol.toLowerCase()}`} style={{ color: "inherit" }}>
                            {tr(r.symbol)}
                          </Link>
                        ) : (
                          tr(r.symbol)
                        )}
                        {r.peg?.status !== "healthy" && (
                          <span className="tag" style={{ ...style, fontSize: 12, padding: "2px 8px" }}>
                            {tr(PEG_LABEL[r.peg?.status ?? "unknown"])}
                          </span>
                        )}
                        {r.action?.state === "paused" && (
                          <span className="tag" style={{ ...PEG_STYLE.paused, fontSize: 12, padding: "2px 8px" }}>{tr("Halted")}</span>
                        )}
                      </span>
                      {r.name !== r.symbol && (
                        <span className="mkt-name">
                          <span className="mkt-full">{tr(r.name)}</span>
                          <span className="mkt-short">{tr(COMPANY[r.symbol]?.name) ?? tr(r.name)}</span>
                        </span>
                      )}
                      {r.mismatch && (
                        <span className="tag" style={{ fontSize: 12, padding: "2px 8px", background: "var(--yellow)", color: "var(--on-bright)" }}>{tr("Not the address Coinbase lists")}</span>
                      )}
                    </span>
                  </div>
                </th>
                <td className="mkt-price" data-label={t("mkt.price")}>
                  <span className="num">{usd(r.peg?.poolPrice)}</span>
                </td>
                <td className="mkt-move num" data-label={open ? tr("Today") : tr("Last session")}>
                  <Move d1={d1} />
                </td>
                <td className="mkt-gap mkt-adv" data-label={t("mkt.gap")}>
                  <span className="num">
                    {gap(r.peg)}
                    <span className="mkt-vs">{" "}{tr("vs NAV")}</span>
                  </span>
                  {r.peg?.refPrice !== undefined && <span className="mkt-sub">{tr.rich("NAV {0}", usd(r.peg.refPrice))}</span>}
                  {r.peg?.refPrice !== undefined && when(r.peg.refUpdatedAt) && <span className="mkt-sub">{tr.rich("as of {0}", when(r.peg.refUpdatedAt))}</span>}
                </td>
                <td className="mkt-wide mkt-adv" data-label={t("mkt.depth")}>
                  <span className="num">{big(r.peg?.poolUsdc)}</span>
                </td>
                <td className="mkt-wide mkt-adv" data-label={t("mkt.per100")}>
                  {r.onAave ? (
                    <>
                      <span className="num">{usd(Math.floor((100 * r.cf) / floor), 0)}</span>
                      <span className="mkt-sub">{r.live ? t("mkt.ltv", { pct: (r.cf * 100).toFixed(0) }) : tr("launch value, live terms unavailable")}</span>
                    </>
                  ) : (
                    <span className="mkt-sub">{tr("Not on Aave")}</span>
                  )}
                </td>
                <td className="mkt-wide mkt-adv mkt-corp" data-label={tr("Corporate actions")}>
                  <span>{tr(action.value)}</span>
                  {action.sub && <span className="mkt-sub">{tr(action.sub)}</span>}
                </td>
                <td className="mkt-act">
                  {(() => {
                    const page = `/stocks/${r.symbol.toLowerCase()}`;
                    return (UNIVERSE as readonly string[]).includes(r.symbol) ? (
                      <span className="mkt-trade">
                        <Link href={`${page}?side=buy#trade`} className="btn btn-ghost btn-sm">{tr("Buy")}</Link>
                        <Link href={`${page}?side=sell#trade`} className="btn btn-ghost btn-sm mkt-wide">{tr("Sell")}</Link>
                      </span>
                    ) : null;
                  })()}
                  {r.collateral ? (
                    <Link href={`/borrow?stock=${r.symbol}#borrow`} className="btn btn-ghost btn-sm mkt-wide mkt-lend">
                      {t("mkt.borrow")}
                    </Link>
                  ) : (
                    <span className="mkt-lend mkt-wide">{r.onAave ? t("mkt.closedLoans") : tr("No loans")}</span>
                  )}
                </td>
              </tr>
            );
            return { symbol: r.symbol, d1, row };
          })}
        />

        <div className="mkt-stats card pad">
          <div>
            <Stat label={t("mkt.ready")} value={big(borrowable)} />
          </div>
          <div>
            <Stat label={t("mkt.rate")} value={borrowApy === undefined ? "n/a" : (borrowApy * 100).toFixed(2) + "% APY"} sub={t("mkt.rateSub")} />
          </div>
          <div>
            <Stat label={t("mkt.floor")} value={String(floor)} sub={t("mkt.floorSub", { pct: dropToLiquidation.toFixed(0) })} />
          </div>
        </div>
        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 10 }}>{tr.rich("{0} Pool prices are at most 5 minutes old. NAV from Chainlink.", when(aaveAt) ? `Aave rates as of ${when(aaveAt)}, checked every few minutes.` : "Aave rates unavailable.")}</p>

        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
          {t("mkt.note", { min: floor })}
        </p>
        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 8 }}>{tr.rich("Match the contract address before you buy: every stock's address and prospectus is in the {0}. Full list at {1}.", <Link href="/docs#stocks">{tr("Docs")}</Link>, <a href="https://www.base.org/assets" target="_blank" rel="noreferrer">{tr("base.org/assets")}</a>)}</p>
      </section>
    </main>
  );
}
