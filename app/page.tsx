import { Suspense } from "react";
import PerpsPill from "@/components/PerpsPill";
import { MAX_LEVERAGE } from "@/lib/perps";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import Icon from "@/components/Icon";
import type { IconName } from "@/lib/icons";
import { getT } from "@/lib/i18nServer";
import Faq, { QA } from "@/components/Faq";
import StockIcon from "@/components/StockIcon";
import TerminalHeroBar from "@/components/TerminalHeroBar";
import Marquee from "@/components/Marquee";
import Discover from "@/components/Discover";
import { getDiscover } from "@/lib/discover";
import ReadyLink from "@/components/ReadyLink";
import MarketRead from "@/components/MarketRead";
import { INSIGHT_KINDS } from "@/lib/readCards";
import WorldMap from "@/components/WorldMap";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

const WALLETS: [IconName, string][] = [
  ["w-coinbase", "Base Account"],
  ["w-metamask", "MetaMask"],
  ["w-rabby", "Rabby"],
  ["w-rainbow", "Rainbow"],
  ["w-phantom", "Phantom"],
];

/** Our own logo file (public/stock-icons) by symbol, so it shows even when Coinbase's list can't be loaded. */
function TokenLogo({ symbol, size = 40 }: { symbol: string; size?: number }) {
  return (
    <span className="logo tk-logo" style={{ width: size, height: size }}>
      <span className="num tk-badge" style={{ fontSize: size * 0.32 }}>
        {symbol.replace(/c$/, "").slice(0, 4)}
      </span>
      <StockIcon symbol={symbol} />
    </span>
  );
}

export default async function Home() {
  const tr = await getTr();
  const t = await getT();
  // The home page only needs the stock list for the ticker. Feature pages load their own data.
  let all: TokenizedStock[] = [];
  try {
    all = await listTokenizedStocks();
  } catch {
    all = [];
  }
  const cases = (await getDiscover()).filter((s) => s.bull && s.bear).map((s) => s.symbol);
  const bySymbol = new Map(all.map((t) => [t.symbol, t]));
  const legs = UNIVERSE.map((sym) => ({ symbol: sym, token: bySymbol.get(sym) }));

  /** Each stock opens its page. The row repeats itself to fill the screen: the repeats work too, but Tab skips them. */
  const ticker = (repeat: boolean) => [
    ...legs.map((l) => (
      <Link key={l.symbol} href={`/stocks/${l.symbol.toLowerCase()}`} prefetch={false} className="mq-i" tabIndex={repeat ? -1 : undefined}>
        <TokenLogo symbol={l.symbol} size={34} />
        {tr(l.symbol)}
        {l.token?.nav_price ? <span className="num">${l.token.nav_price.toFixed(2)}</span> : null}
      </Link>
    )),
    <span key="tag" className="mq-i">
      <Icon name="ph-sparkle" size={18} />{tr("Stock Port · your port of entry to Tokenized Stocks")}</span>,
  ];
  const infoItems = [
    <span key="a" className="mq-i">
      <Icon name="ph-shield-check" size={20} />{tr("No unlimited approvals")}</span>,
    <span key="b" className="mq-i">
      <Icon name="ph-shield-check" size={20} />{tr("Live health and liquidation price on every loan")}</span>,
    <span key="c" className="mq-i">
      <Icon name="ph-lightning" size={20} />{tr("Loop a stock in one transaction")}</span>,
    <span key="e" className="mq-i">
      <Icon name="net-base" size={18} />{tr("Built on Base · every tx verifiable onchain")}</span>,
  ];

  return (
    <main className="home">
      <WorldMap />
      <div className="glowbg">
      <header className="wrap" style={{ position: "relative", textAlign: "center", paddingTop: "clamp(40px, 7vw, 80px)", paddingBottom: 48 }}>
        <PerpsPill max={MAX_LEVERAGE} />
        <h1 className="disp" style={{ fontSize: "clamp(38px,7.4vw,84px)", lineHeight: 1.04, margin: 0, textWrap: "balance" }}>
          {t("home.title")}
        </h1>
        <p className="muted" style={{ maxWidth: 620, margin: "20px auto 0", fontSize: 19 }}>
          {t("home.sub")}
        </p>
        <TerminalHeroBar cases={cases} />
        <div style={{ display: "flex", justifyContent: "center", marginTop: 20 }}>
          <ReadyLink href="/markets" className="btn btn-blue magnet">
            {t("home.cta1")}
          </ReadyLink>
        </div>
      </header>
      </div>

      <Marquee top={ticker(false)} repeat={ticker(true)} bottom={infoItems} label="Basket tokens and how Stock Port works" />

      <section id="insights" className="sec cat" style={{ paddingBottom: 8 }}>
        <div className="cat-sides" aria-hidden="true" />
        <div className="wrap">
          <div className="gate-head">
            <h2 className="disp gate-title">{t("home.insights")}</h2>
          </div>
          <Suspense fallback={<div className="card skel" style={{ height: 260 }} />}>
            <MarketRead kinds={INSIGHT_KINDS} max={3} />
          </Suspense>
          <p style={{ textAlign: "center", marginTop: 24 }}>
            <Link href="/insights" className="glide magnet">
              <span>{t("home.insightsAll")}</span>
            </Link>
          </p>
        </div>
      </section>

      <section id="discover" className="sec" style={{ paddingBottom: 8 }}>
        <div className="wrap gate-head">
          <h2 className="disp gate-title">{t("home.discover")}</h2>
        </div>
        <div className="disc-band">
          <div className="disc-bg" aria-hidden="true" />
          <div className="wrap">
            <Discover />
          </div>
        </div>
      </section>

      <section className="wrap sec" style={{ paddingBottom: 48 }}>
        <div className="gate-head">
          <h2 className="disp gate-title">{t("home.how1")}</h2>
        </div>
        <div className="steps">
          {(
            [
              ["ph-wallet", t("home.s1t"), t("home.s1d")],
              ["ph-arrows-left-right", t("home.s2t"), t("home.s2d")],
              ["ph-eye", t("home.s3t"), t("home.s3d")],
            ] as [IconName, string, string][]
          ).map(([icon, title, body]) => (
            <div key={title} className="card pad step">
              <div className="step-icon">
                <Icon name={icon} size={22} />
              </div>
              <div className="step-title">{tr(title)}</div>
              <div className="step-body">{tr(body)}</div>
            </div>
          ))}
        </div>
        <div className="wallets">
          <span>{t("home.worksWith")}</span>
          <span style={{ display: "inline-flex", gap: 8 }}>
            {WALLETS.map(([icon, name]) => (
              <span key={name} title={tr(name)} role="img" aria-label={tr(name)} className="wallet-chip">
                <Icon name={icon} size={22} />
              </span>
            ))}
          </span>
        </div>
        <p style={{ marginTop: 16, textAlign: "center" }}>
          <Link href="/learn" className="gate-help">{tr("New to stocks? Start with Learn")}</Link>
        </p>
      </section>

      <Faq />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: QA.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
        }}
      />

    </main>
  );
}
