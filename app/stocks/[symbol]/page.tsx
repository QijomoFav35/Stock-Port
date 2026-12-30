/**
 * /stocks/[symbol]: one page per tokenized stock, readable without a wallet.
 * Name, contract and prospectus come from Coinbase's tokenized stock API; loan terms from Aave V4.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import StockChart from "@/components/StockChart";
import StockPrice from "@/components/StockPrice";
import StockThesis from "@/components/StockThesis";
import WatchStar from "@/components/WatchStar";
import StockTrade from "@/components/StockTrade";
import { MIN_HEALTH, STOCK_RESERVES, WEEKEND_MIN_HEALTH } from "@/lib/aave";
import { corpActionStatuses } from "@/lib/corporateActions";
import { keep } from "@/lib/fresh";
import { basketFor, UNIVERSE } from "@/lib/baskets";
import { companyName, quote, ticker } from "@/lib/insights";
import { pegHealthToShow } from "@/lib/pegHealth";
import { chartCandles, getPerpMarkets } from "@/lib/perpMarkets";
import { PERP_SYMBOLS } from "@/lib/perps";
import { stockColors } from "@/lib/stockColors";
import { getThesis, view } from "@/lib/thesis";
import { getMetadata, listTokenizedStocks } from "@/lib/tokenizedStocks";
import { basescanAddress } from "@/lib/txGuard";
import { stockIcon } from "@/lib/stockIcons";
import { getTr } from "@/lib/i18nServer";

export const revalidate = 300;
export const dynamicParams = true; // any casing (/stocks/NVDAc) resolves; unknown symbols still 404

/** "nvdac" → "NVDAc"; undefined if it isn't a stock Stock Port lists. */
const resolve = (raw: string) => UNIVERSE.find((s) => s.toLowerCase() === raw.toLowerCase());

export function generateStaticParams() {
  return UNIVERSE.map((s) => ({ symbol: s.toLowerCase() }));
}

async function load(symbol: string) {
  const [list, meta] = await Promise.all([
    listTokenizedStocks().catch(() => []),
    getMetadata(symbol).catch(() => undefined),
  ]);
  const token = list.find((t) => t.symbol === symbol);
  return { token, meta, name: meta?.name ?? token?.name ?? symbol };
}

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }): Promise<Metadata> {
  const symbol = resolve((await params).symbol);
  if (!symbol) return {};
  const [{ name }, thesis] = await Promise.all([load(symbol), getThesis(symbol)]);
  const share = thesis && {
    title: `${ticker(symbol)}: bull vs bear`,
    description: `What could go right for ${name}, and what could go wrong. Side by side on Stock Port.`,
    images: [{ url: `/stocks/${symbol.toLowerCase()}/image`, width: 1200, height: 630 }],
  };
  return {
    ...(share && {
      openGraph: { type: "website" as const, siteName: "Stock Port", ...share },
      twitter: { card: "summary_large_image" as const, site: "@0xStockport", ...share },
    }),
    title:
      name === symbol
        ? `${symbol} · Tokenized stock on Base · Stock Port`
        : `${name} (${symbol}) · Tokenized stock on Base · Stock Port`,
    description: `Buy ${symbol}, the tokenized ${name} stock, with USDC on Base from $1. Self-custody. See the contract, the prospectus and what you can borrow against it.`,
    alternates: { canonical: `/stocks/${symbol.toLowerCase()}` },
  };
}

const usd = (n?: number) =>
  n === undefined || !Number.isFinite(n)
    ? "n/a"
    : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function StockPage({ params }: { params: Promise<{ symbol: string }> }) {
  const tr = await getTr();
  const symbol = resolve((await params).symbol);
  if (!symbol) notFound();
  const perp = PERP_SYMBOLS.find((s) => s === symbol);
  // The chart and the pool price never hold the page back: after a moment it goes out and they follow.
  const soon = <T,>(p: Promise<T>, none: T) =>
    Promise.race([p.catch(() => none), new Promise<T>((r) => setTimeout(() => r(none), 1_500))]);
  const [{ token, meta, name }, q, thesis, candles, feed] = await Promise.all([
    load(symbol),
    quote(symbol).catch(() => undefined),
    getThesis(symbol),
    perp ? soon(chartCandles(perp, "60"), []) : [],
    perp
      ? soon(
          getPerpMarkets().then((l) => l.find((m) => m.symbol === symbol)?.feed),
          undefined,
        )
      : undefined,
  ]);
  const onchain = token ? (await soon(pegHealthToShow([token]), []))[0]?.poolPrice : undefined;
  const halted = token && (await soon(keep(`halt:${symbol}`, 60_000, 60_000, () => corpActionStatuses([{ symbol, token: token.contract_address as `0x${string}` }])), []))[0]?.state === "paused";
  // Splits change how many shares one token stands for (Sandisk: 8). Dividends move it by a fraction of a percent, not worth a line.
  const per = token?.multiplier ?? 1;
  const shares = per > 0 && Math.abs(per - 1) >= 0.01 ? Number(per.toFixed(4)) : 1;
  const [c1, c2] = stockColors(symbol);
  const reserve = STOCK_RESERVES.find((r) => r.symbol === symbol);
  const basket = basketFor(symbol);
  const icon = stockIcon(symbol);
  const contract = token?.contract_address ?? meta?.contract_address;
  const named = name !== symbol;

  const faq: [string, string][] = [
    [
      `How do I buy ${symbol}?`,
      basket
        ? `Connect a wallet or sign in with email, then buy ${symbol} on this page with USDC on Base, from $1. It lands in your own wallet. It's also part of the ${basket.name} basket.`
        : `Connect a wallet or sign in with email and buy with USDC on Base. ${symbol} lands in your own wallet.`,
    ],
    [
      `Can I borrow against ${symbol}?`,
      reserve
        ? `Yes. Deposit ${symbol} on Aave V4 and borrow USDC against it without selling. At launch terms, $100 of ${symbol} lets you borrow about $${Math.floor((100 * reserve.collateralFactor) / MIN_HEALTH)} at a health factor of ${MIN_HEALTH}, or $${Math.floor((100 * reserve.collateralFactor) / WEEKEND_MIN_HEALTH)} at ${WEEKEND_MIN_HEALTH} while the US market is closed.`
        : `Not yet. ${symbol} isn't a collateral on Aave V4.`,
    ],
    [
      named ? `Do I own ${name} shares?` : `Do I own shares?`,
      `No. ${symbol} tracks a reference price and grants no shareholder or voting rights. Read the prospectus before you buy.`,
    ],
    [`Who can buy ${symbol}?`, `Tokenized stocks are not available in the US, the UK or other restricted regions.`],
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };

  return (
    <main className="stk" style={{ "--c1": c1, "--c2": c2 } as CSSProperties}>
      <div className="px-glow" aria-hidden="true" />
      <section className="wrap" style={{ paddingTop: 32, paddingBottom: 64 }}>
        <header className="stk-head">
          {icon && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={icon} width={56} height={56} alt="" />
          )}
          <div>
            <h1 className="disp">{tr(companyName(symbol))}</h1>
            <div className="muted">{tr.rich("{0} on Base", symbol)}</div>
          </div>
          <WatchStar symbol={symbol} />
          <StockPrice symbol={symbol} quote={q} onchain={onchain} />
        </header>

        <div className="stk-grid">
          {perp && (
            <div className="stk-a">
              <StockChart
                symbol={symbol}
                feed={feed ?? symbol}
                name={companyName(symbol)}
                shares={shares}
                first={candles.slice(-90).map(({ time, open, high, low, close }) => ({ time, open, high, low, close }))}
              />
            </div>
          )}
          {basket && contract && (
            <div className="stk-b">
              <StockTrade
                stock={{ symbol, name, address: contract, decimals: token?.decimals, nav: token?.nav_price }}
                basket={basket}
                halted={halted}
              />
            </div>
          )}
          <div className="stk-c">
            <StockThesis symbol={symbol} ticker={ticker(symbol)} thesis={thesis && view(thesis)} />
          </div>
          <div className="card pad stk-d" style={{ display: "grid", gap: 14, fontSize: 15, alignContent: "start" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span className="muted">{tr("Reference price (NAV)")}</span>
              <span className="num">{usd(token?.nav_price)}</span>
            </div>
            {shares !== 1 && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span className="muted">1 {symbol}</span>
                <span className="num">{tr.rich("{0} shares", String(shares))}</span>
              </div>
            )}
            {onchain && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span className="muted">{tr("Pool price on Base")}</span>
                <span className="num">{usd(onchain)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span className="muted">{tr("Borrow on Aave V4")}</span>
              <span>{reserve ? tr(`Yes, up to ${Math.round(reserve.collateralFactor * 100)}%`) : tr("Not yet")}</span>
            </div>
            {contract && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span className="muted">{tr("Contract")}</span>
                <a className="mono" href={basescanAddress(contract as `0x${string}`)} target="_blank" rel="noreferrer">
                  {contract.slice(0, 6)}…{contract.slice(-4)}
                </a>
              </div>
            )}
            {meta?.prospectus_url && (
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span className="muted">{tr("Prospectus")}</span>
                <a href={meta.prospectus_url} target="_blank" rel="noreferrer">{tr("Read it")}</a>
              </div>
            )}
            <div style={{ display: "grid", gap: 10, marginTop: 6 }}>
              {basket && (
                <Link href={`/baskets?basket=${basket.id}#trade`} className="btn btn-ghost">{tr.rich("Buy it in {0}", basket.name)}</Link>
              )}
              {reserve && (
                <Link href={`/borrow?stock=${symbol}#borrow`} className="btn btn-ghost">{tr.rich("Borrow against {0}", symbol)}</Link>
              )}
              <Link href={`/perps?stock=${symbol}`} className="btn btn-ghost">{tr.rich("Long or short {0}", ticker(symbol))}</Link>
            </div>
          </div>
        </div>

        <h2 style={{ marginTop: 40, fontSize: 22, fontWeight: 600 }}>{tr("Questions")}</h2>
        <div style={{ display: "grid", gap: 18, maxWidth: 720, marginTop: 14 }}>
          {faq.map(([q, a]) => (
            <div key={q}>
              <div style={{ fontWeight: 600 }}>{tr(q)}</div>
              <p className="muted" style={{ margin: "6px 0 0" }}>
                {tr(a)}
              </p>
            </div>
          ))}
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 32 }}>{tr.rich("Not investment advice. Check the contract address against {0} before you buy.", <a href="https://www.base.org/assets">{tr("base.org/assets")}</a>)}</p>
      </section>
      <JsonLd data={jsonLd} />
    </main>
  );
}
