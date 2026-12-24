/**
 * /stocks/[symbol]: one page per tokenized stock, readable without a wallet.
 * Name, contract and prospectus come from Coinbase's tokenized stock API; loan terms from Aave V4.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import GateHead from "@/components/GateHead";
import JsonLd from "@/components/JsonLd";
import StockThesis from "@/components/StockThesis";
import StockTrade from "@/components/StockTrade";
import { MIN_HEALTH, STOCK_RESERVES } from "@/lib/aave";
import { basketFor, UNIVERSE } from "@/lib/baskets";
import { quote, ticker } from "@/lib/insights";
import { getThesis, view } from "@/lib/thesis";
import { getMetadata, listTokenizedStocks } from "@/lib/tokenizedStocks";
import { basescanAddress } from "@/lib/txGuard";
import { stockIcon } from "@/lib/stockIcons";

export const revalidate = 300;
export const dynamicParams = true; // any casing (/stocks/NVDAc) resolves; unknown symbols still 404

/** "nvdac" → "NVDAc"; undefined if it isn't a stock Stock Port lists. */
const resolve = (raw: string) => UNIVERSE.find((s) => s.toLowerCase() === raw.toLowerCase());

export function generateStaticParams() {
  return UNIVERSE.map((s) => ({ symbol: s.toLowerCase() }));
}

async function load(symbol: string) {
  const [list, meta] = await Promise.all([listTokenizedStocks().catch(() => []), getMetadata(symbol).catch(() => undefined)]);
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
    ...(share && { openGraph: { type: "website" as const, siteName: "Stock Port", ...share }, twitter: { card: "summary_large_image" as const, site: "@0xStockport", ...share } }),
    title: name === symbol ? `${symbol} · Tokenized stock on Base · Stock Port` : `${name} (${symbol}) · Tokenized stock on Base · Stock Port`,
    description: `Buy ${symbol}, the tokenized ${name} stock, with USDC on Base from $1. Self-custody. See the contract, the prospectus and what you can borrow against it.`,
    alternates: { canonical: `/stocks/${symbol.toLowerCase()}` },
  };
}

const usd = (n?: number) => (n === undefined || !Number.isFinite(n) ? "n/a" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export default async function StockPage({ params }: { params: Promise<{ symbol: string }> }) {
  const symbol = resolve((await params).symbol);
  if (!symbol) notFound();
  const [{ token, meta, name }, q, thesis] = await Promise.all([load(symbol), quote(symbol).catch(() => undefined), getThesis(symbol)]);
  const reserve = STOCK_RESERVES.find((r) => r.symbol === symbol);
  const basket = basketFor(symbol);
  const icon = stockIcon(symbol);
  const contract = token?.contract_address ?? meta?.contract_address;
  const named = name !== symbol;
  const navAt = token?.nav_price_updated_at ? new Date(token.nav_price_updated_at) : undefined;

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
        ? `Yes. Deposit ${symbol} on Aave V4 and borrow USDC against it without selling. At launch terms, $100 of ${symbol} lets you borrow about $${Math.floor((100 * reserve.collateralFactor) / MIN_HEALTH)} while keeping a health factor of ${MIN_HEALTH}.`
        : `Not yet. ${symbol} isn't a collateral on Aave V4.`,
    ],
    [named ? `Do I own ${name} shares?` : `Do I own shares?`, `No. ${symbol} tracks a reference price and grants no shareholder or voting rights. Read the prospectus before you buy.`],
    [`Who can buy ${symbol}?`, `Tokenized stocks are not available in the US, the UK or other restricted regions.`],
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };

  return (
    <main>
      <section className="wrap" style={{ paddingTop: 40, paddingBottom: 64, maxWidth: 760 }}>
        <GateHead
          page
          label="Stocks"
          help=""
          title={
            named ? (
              <>
                {name}
                <br />
                <em>{symbol} on Base.</em>
              </>
            ) : (
              <>{symbol} on Base.</>
            )
          }
          sub={`${named ? `Tokenized ${name} stock` : "A tokenized stock"}. Buy from $1.`}
        />

        {basket && contract && (
          <div style={{ marginBottom: 16 }}>
            <StockTrade stock={{ symbol, name, address: contract, decimals: token?.decimals, nav: token?.nav_price }} basket={basket} />
          </div>
        )}

        <StockThesis symbol={symbol} ticker={ticker(symbol)} quote={q} thesis={thesis && view(thesis)} />

        <div className="card pad" style={{ display: "grid", gap: 14, fontSize: 15 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={icon} width={40} height={40} alt="" style={{ borderRadius: 999 }} />
            )}
            <div>
              <div style={{ fontWeight: 600 }}>{symbol}</div>
              {named && (
                <div className="muted" style={{ fontSize: 13 }}>
                  {name}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <span className="muted">Reference price (NAV)</span>
            <span className="num">
              {usd(token?.nav_price)}
              {navAt && <span className="muted" style={{ fontSize: 12 }}> · as of {navAt.toUTCString().slice(5, 22)} UTC</span>}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <span className="muted">Borrow on Aave V4</span>
            <span>{reserve ? `Yes, up to ${Math.round(reserve.collateralFactor * 100)}%` : "Not yet"}</span>
          </div>
          {contract && (
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span className="muted">Contract</span>
              <a className="mono" href={basescanAddress(contract as `0x${string}`)} target="_blank" rel="noreferrer">
                {contract.slice(0, 6)}…{contract.slice(-4)}
              </a>
            </div>
          )}
          {meta?.prospectus_url && (
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span className="muted">Prospectus</span>
              <a href={meta.prospectus_url} target="_blank" rel="noreferrer">
                Read it
              </a>
            </div>
          )}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
            {basket && (
              <Link href={`/baskets?basket=${basket.id}#trade`} className="btn btn-ghost">
                Buy it in {basket.name}
              </Link>
            )}
            {reserve && (
              <Link href={`/borrow?stock=${symbol}#borrow`} className="btn btn-ghost">
                Borrow against {symbol}
              </Link>
            )}
            <Link href={`/perps?stock=${symbol}`} className="btn btn-ghost">
              Long or short {ticker(symbol)}
            </Link>
            <Link href="/markets" className="btn btn-ghost">
              All markets
            </Link>
          </div>
        </div>

        <h2 style={{ marginTop: 40, fontSize: 22, fontWeight: 600 }}>Questions</h2>
        <div style={{ display: "grid", gap: 18 }}>
          {faq.map(([q, a]) => (
            <div key={q}>
              <div style={{ fontWeight: 600 }}>{q}</div>
              <p className="muted" style={{ margin: "6px 0 0" }}>
                {a}
              </p>
            </div>
          ))}
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 32 }}>
          Not investment advice. Check the contract address against <a href="https://www.base.org/assets">base.org/assets</a> before you buy.
        </p>
      </section>
      <JsonLd data={jsonLd} />
    </main>
  );
}
