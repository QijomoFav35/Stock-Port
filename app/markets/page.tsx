import { stockIcon } from "@/lib/stockIcons";
/**
 * /markets: every stock you can borrow against on Stock Port, browsable without a wallet.
 * Price and depth come from the Aerodrome pool our swaps use, NAV from Chainlink, terms from Aave V4.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { MIN_HEALTH, STOCK_RESERVES } from "@/lib/aave";
import { aaveMarketsReadAt, getAaveMarkets, type AaveMarket } from "@/lib/aaveMarkets";
import { getMetadata, listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import { getPegHealth } from "@/lib/pegHealth";
import { PEG_LABEL, PEG_STYLE, type PegHealth } from "@/lib/peg";
import { getT } from "@/lib/i18nServer";
import { corpActionStatuses, type CorpActionStatus } from "@/lib/corporateActions";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Markets · Stock Port",
  description: "Every tokenized stock you can borrow USDC against on Base: live price, gap to the real share price, pool depth and how much you can borrow per $100.",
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
/** 0xb200...108C, the way Basescan and base.org shorten addresses. */
const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;
const gap = (p?: PegHealth) => (p?.spreadPct === undefined ? "n/a" : `${p.spreadPct > 0 ? "+" : ""}${p.spreadPct.toFixed(2)}%`);

async function load() {
  const [tokens, aave] = await Promise.all([
    listTokenizedStocks().catch((): TokenizedStock[] => []),
    getAaveMarkets().catch((): AaveMarket[] => []),
  ]);
  const listed = tokens.filter((t) => STOCK_RESERVES.some((r) => r.symbol === t.symbol));
  const [pegs, actions, meta] = await Promise.all([
    getPegHealth(listed).catch((): PegHealth[] => []),
    corpActionStatuses(STOCK_RESERVES.map((r) => ({ symbol: r.symbol, token: r.token }))).catch((): CorpActionStatus[] => []),
    // Prospectus links from Coinbase's metadata API (cached 1h). A failed lookup only hides that link.
    Promise.all(STOCK_RESERVES.map((r) => getMetadata(r.symbol).catch(() => undefined))),
  ]);
  const usdc = aave.find((m) => m.symbol === "USDC");
  const rows = STOCK_RESERVES.map((r) => {
    const t = tokens.find((x) => x.symbol === r.symbol);
    const m = aave.find((x) => x.reserveId === r.reserveId.toString());
    const peg = pegs.find((p) => p.symbol === r.symbol);
    const cf = m?.collateralFactor ?? r.collateralFactor;
    // No live terms from Aave: show launch values, say so, and never call the stock open on a guess.
    const action = actions.find((a) => a.symbol === r.symbol);
    const prospectus = meta.find((x) => x?.symbol === r.symbol)?.prospectus_url;
    // The address we trade and borrow with must be the one Coinbase lists. Unknown (API down) is not a mismatch.
    const mismatch = !!t && t.contract_address.toLowerCase() !== r.token.toLowerCase();
    return { token: r.token, prospectus: prospectus?.startsWith("https://") ? prospectus : undefined, mismatch, symbol: r.symbol, name: t?.name ?? r.symbol, icon: stockIcon(r.symbol) ?? t?.icon_url, peg, cf, live: !!m, collateral: m ? m.canUseAsCollateral && cf > 0 : true, action };
  }).sort((a, b) => (b.peg?.poolUsdc ?? 0) - (a.peg?.poolUsdc ?? 0));
  return { rows, borrowApy: usdc?.borrowApy, borrowable: usdc?.borrowable, aaveAt: usdc ? aaveMarketsReadAt() : undefined };
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--g60)" }}>{label}</div>
      <div className="num" style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: "var(--g60)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

export default async function MarketsPage() {
  const [{ rows, borrowApy, borrowable, aaveAt }, t] = await Promise.all([load(), getT()]);
  const dropToLiquidation = (1 - 1 / MIN_HEALTH) * 100;
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 960 }}>
        <GateHead
          page
          gate="MKT"
          label={t("mkt.label")}
          title={
            <>
              {t("mkt.title1")}
            </>
          }
          sub={t("mkt.sub")}
        />

        <MarketClock />

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label={t("mkt.ready")} value={big(borrowable)} />
          </div>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label={t("mkt.rate")} value={borrowApy === undefined ? "n/a" : (borrowApy * 100).toFixed(2) + "% APY"} sub={t("mkt.rateSub")} />
          </div>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label={t("mkt.floor")} value={`Health ${MIN_HEALTH}`} sub={t("mkt.floorSub", { pct: dropToLiquidation.toFixed(0) })} />
          </div>
        </div>
        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 10 }}>
          {when(aaveAt) ? `USDC and the borrow rate read from Aave at ${when(aaveAt)}, refreshed every 5 minutes.` : "Aave figures could not be read just now."} Pool
          prices and depth come from Aerodrome pools on Base and are at most a minute old. NAV is Chainlink&apos;s reference price, with the time it
          last updated on each stock.
        </p>

        <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
          {rows.map((r) => {
            const style = PEG_STYLE[r.peg?.status ?? "unknown"];
            return (
              <div key={r.symbol} className="card pad">
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  {r.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.icon} alt="" width={36} height={36} style={{ borderRadius: 999 }} />
                  ) : (
                    <span style={{ width: 36, height: 36, borderRadius: 999, background: "var(--raised)" }} />
                  )}
                  <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                    <div className="disp" style={{ fontSize: 18 }}>
                      {r.symbol}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--g60)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</div>
                  </div>
                  <span className="tag" style={{ ...style, fontSize: 11, padding: "4px 10px" }}>
                    {PEG_LABEL[r.peg?.status ?? "unknown"]}
                  </span>
                  {r.collateral ? (
                    <Link href={`/borrow?stock=${r.symbol}`} className="btn btn-blue btn-sm">
                      {t("mkt.borrow")}
                    </Link>
                  ) : (
                    <span className="tag" style={{ fontSize: 11 }}>
                      {t("mkt.closedLoans")}
                    </span>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16, marginTop: 16 }}>
                  <Stat label={t("mkt.price")} value={usd(r.peg?.poolPrice)} sub={t("mkt.inPool")} />
                  <Stat label={t("mkt.gap")} value={gap(r.peg)} sub={r.peg?.refPrice ? `NAV ${usd(r.peg.refPrice)}${when(r.peg.refUpdatedAt) ? `, ${when(r.peg.refUpdatedAt)}` : ""}` : undefined} />
                  <Stat label={t("mkt.depth")} value={big(r.peg?.poolUsdc)} sub={t("mkt.depthSub")} />
                  <Stat label="Corporate actions" value={corp(r.action).value} sub={corp(r.action).sub} />
                  <Stat label={t("mkt.per100")} value={usd((100 * r.cf) / MIN_HEALTH, 0)} sub={r.live ? t("mkt.ltv", { pct: (r.cf * 100).toFixed(0) }) : "launch value, live terms unavailable"} />
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 16px", marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)", fontSize: 13 }}>
                  <span className="muted">Contract</span>
                  <a href={`https://basescan.org/token/${r.token}`} target="_blank" rel="noreferrer" className="num" title={r.token}>
                    {short(r.token)}
                  </a>
                  {r.prospectus && (
                    <a href={r.prospectus} target="_blank" rel="noreferrer">
                      Prospectus
                    </a>
                  )}
                  {r.mismatch && (
                    <span className="tag" style={{ fontSize: 11, padding: "4px 10px", background: "var(--yellow)", color: "var(--ink)" }}>
                      Not the address Coinbase lists
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
          {t("mkt.note", { min: MIN_HEALTH })}
        </p>
        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 8 }}>
          Match the contract address before you buy: Coinbase issues every token on this page, and its own list is at{" "}
          <a href="https://www.base.org/assets" target="_blank" rel="noreferrer">
            base.org/assets
          </a>
          .
        </p>
      </section>
    </main>
  );
}
