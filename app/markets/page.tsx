/**
 * /markets: every stock you can borrow against on Stock Port, browsable without a wallet.
 * Price and depth come from the Aerodrome pool our swaps use, NAV from Chainlink, terms from Aave V4.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import GateHead from "@/components/GateHead";
import MarketClock from "@/components/MarketClock";
import { MIN_HEALTH, STOCK_RESERVES } from "@/lib/aave";
import { getAaveMarkets, type AaveMarket } from "@/lib/aaveMarkets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import { getPegHealth } from "@/lib/pegHealth";
import { PEG_LABEL, PEG_STYLE, type PegHealth } from "@/lib/peg";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Markets · Stock Port",
  description: "Every tokenized stock you can borrow USDC against on Base: live price, gap to the real share price, pool depth and how much you can borrow per $100.",
};

const usd = (n?: number, d = 2) => (n === undefined || !Number.isFinite(n) ? "—" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const big = (n?: number) =>
  n === undefined || !Number.isFinite(n) ? "—" : "$" + (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : n.toFixed(0));
const gap = (p?: PegHealth) => (p?.spreadPct === undefined ? "—" : `${p.spreadPct > 0 ? "+" : ""}${p.spreadPct.toFixed(2)}%`);

async function load() {
  const [tokens, aave] = await Promise.all([
    listTokenizedStocks().catch((): TokenizedStock[] => []),
    getAaveMarkets().catch((): AaveMarket[] => []),
  ]);
  const listed = tokens.filter((t) => STOCK_RESERVES.some((r) => r.symbol === t.symbol));
  const pegs = await getPegHealth(listed).catch((): PegHealth[] => []);
  const usdc = aave.find((m) => m.symbol === "USDC");
  const rows = STOCK_RESERVES.map((r) => {
    const t = tokens.find((x) => x.symbol === r.symbol);
    const m = aave.find((x) => x.reserveId === r.reserveId.toString());
    const peg = pegs.find((p) => p.symbol === r.symbol);
    const cf = m?.collateralFactor ?? r.collateralFactor;
    return { symbol: r.symbol, name: t?.name ?? r.symbol, icon: t?.icon_url, peg, cf, collateral: m?.canUseAsCollateral ?? true };
  }).sort((a, b) => (b.peg?.poolUsdc ?? 0) - (a.peg?.poolUsdc ?? 0));
  return { rows, borrowApy: usdc?.borrowApy, borrowable: usdc?.borrowable };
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
  const { rows, borrowApy, borrowable } = await load();
  const dropToLiquidation = (1 - 1 / MIN_HEALTH) * 100;
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 960 }}>
        <GateHead
          page
          gate="MKT"
          label="Markets"
          title={
            <>
              Every stock you can borrow against. <em>Live.</em>
            </>
          }
          sub="No wallet needed to look. Price and depth come from the Aerodrome pool our swaps use, the real share price (NAV) from Chainlink, and loan terms from Aave V4 on Base."
        />

        <MarketClock />

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label="USDC ready to borrow" value={big(borrowable)} />
          </div>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label="Borrow rate" value={borrowApy === undefined ? "—" : (borrowApy * 100).toFixed(2) + "% APY"} sub="Same rate for every stock" />
          </div>
          <div className="card pad" style={{ flex: "1 1 200px" }}>
            <Stat label="Our safety floor" value={`Health ${MIN_HEALTH}`} sub={`A new loan survives a ${dropToLiquidation.toFixed(0)}% drop`} />
          </div>
        </div>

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
                      Borrow
                    </Link>
                  ) : (
                    <span className="tag" style={{ fontSize: 11 }}>
                      Not open for loans
                    </span>
                  )}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 16, marginTop: 16 }}>
                  <Stat label="Price" value={usd(r.peg?.poolPrice)} sub="in the pool" />
                  <Stat label="Gap to share price" value={gap(r.peg)} sub={r.peg?.refPrice ? `NAV ${usd(r.peg.refPrice)}` : undefined} />
                  <Stat label="USDC in pool" value={big(r.peg?.poolUsdc)} sub="tradable depth" />
                  <Stat label="Borrow per $100" value={usd((100 * r.cf) / MIN_HEALTH, 0)} sub={`max ${(r.cf * 100).toFixed(0)}% LTV`} />
                </div>
              </div>
            );
          })}
        </div>

        <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 16 }}>
          Borrow per $100 is what you can take at our health floor of {MIN_HEALTH}, not Aave&apos;s maximum. Tokenized stocks track a reference price and
          grant no shareholder rights. Not available in the US, UK or other restricted regions.
        </p>
      </section>
    </main>
  );
}
