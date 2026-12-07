import Link from "next/link";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import Icon from "@/components/Icon";
import type { IconName } from "@/lib/icons";
import { getT } from "@/lib/i18nServer";
import Faq from "@/components/Faq";
import StockIcon from "@/components/StockIcon";
import ProofStrip from "@/components/ProofStrip";
import Marquee from "@/components/Marquee";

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
  const t = await getT();
  // The home page only needs the stock list for the ticker. Feature pages load their own data.
  let all: TokenizedStock[] = [];
  try {
    all = await listTokenizedStocks();
  } catch {
    all = [];
  }
  const bySymbol = new Map(all.map((t) => [t.symbol, t]));
  const legs = UNIVERSE.map((sym) => ({ symbol: sym, token: bySymbol.get(sym) }));

  const tickerItems = legs.map((l) => (
    <span key={l.symbol} className="mq-i">
      <TokenLogo symbol={l.symbol} size={28} />
      {l.symbol}
      {l.token?.nav_price ? <span className="num">${l.token.nav_price.toFixed(2)}</span> : null}
    </span>
  ));
  tickerItems.push(
    <span key="tag" className="mq-i">
      <Icon name="ph-sparkle" size={18} />
      Stock Port · your port of entry to Tokenized Stocks
    </span>,
  );
  const infoItems = [
    <span key="a" className="mq-i">
      <Icon name="ph-shield-check" size={20} />
      Exact approvals, never infinite
    </span>,
    <span key="b" className="mq-i">
      <Icon name="ph-shield-check" size={20} />
      Live health and liquidation price on every loan
    </span>,
    <span key="c" className="mq-i">
      <Icon name="ph-lightning" size={20} />
      Loop up to 2x
    </span>,
    <span key="e" className="mq-i">
      <Icon name="net-base" size={18} />
      Built on Base · every tx verifiable onchain
    </span>,
  ];

  return (
    <main>
      <div className="glowbg" style={{ position: "relative" }}>
      <div className="gridbg" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
      <header className="wrap" style={{ position: "relative", textAlign: "center", paddingTop: "clamp(40px, 7vw, 80px)", paddingBottom: 48 }}>
        <h1 className="disp" style={{ fontSize: "clamp(46px,7.4vw,84px)", lineHeight: 1.02, margin: 0 }}>
          {t("home.title1")} {t("home.title2")}
        </h1>
        <p className="muted" style={{ maxWidth: 620, margin: "20px auto 0", fontSize: 19 }}>
          {t("home.sub")}
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 32, flexWrap: "wrap" }}>
          <a href="/baskets" className="btn btn-blue">
            {t("home.cta1")}
          </a>
          <a href="/borrow" className="btn btn-ghost">
            {t("home.cta2")}
          </a>
        </div>
        <p style={{ marginTop: 16 }}>
          <Link href="/learn" className="gate-help">
            New to stocks? Start with Learn
          </Link>
        </p>
        <ProofStrip />
        <div className="wallets">
          <span>{t("home.worksWith")}</span>
          {WALLETS.map(([icon, name]) => (
            <span key={name} className="wallet">
              <Icon name={icon} size={18} />
              {name}
            </span>
          ))}
        </div>
      </header>
      </div>

      <Marquee top={tickerItems} bottom={infoItems} label="Basket tokens and how Stock Port works" />

      <section className="wrap sec" style={{ paddingBottom: 8 }}>
        <div className="gate-head" style={{ marginBottom: 0 }}>
          <h2 className="disp gate-title">
            {t("home.guard1")} {t("home.guard2")}
          </h2>
          <p className="gate-sub">{t("home.guardSub")}</p>
          <p style={{ marginTop: 24 }}>
            <Link href="/borrow#guard" className="btn btn-ghost">
              Turn on Loan Guard
            </Link>
          </p>
        </div>
      </section>

      <section className="wrap sec" style={{ paddingBottom: 48 }}>
        <div className="gate-head">
          <h2 className="disp gate-title">
            {t("home.how1")} {t("home.how2")}
          </h2>
        </div>
        <ol className="steps">
          {[
            [t("home.s1t"), t("home.s1d")],
            [t("home.s2t"), t("home.s2d")],
            [t("home.s3t"), t("home.s3d")],
          ].map(([title, body], i) => (
            <li key={title} className="step">
              <span className="step-num">{i + 1}</span>
              <div className="step-title">{title}</div>
              <div className="step-body">{body}</div>
            </li>
          ))}
        </ol>
      </section>

      <Faq />

    </main>
  );
}
