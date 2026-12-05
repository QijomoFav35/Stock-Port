import Link from "next/link";
import { UNIVERSE } from "@/lib/baskets";
import { listTokenizedStocks, type TokenizedStock } from "@/lib/tokenizedStocks";
import GuardAgent from "@/components/GuardAgent";
import GatesBoard from "@/components/GatesBoard";
import Icon from "@/components/Icon";
import type { IconName } from "@/lib/icons";
import type { ReactNode } from "react";
import { getT } from "@/lib/i18nServer";
import Faq from "@/components/Faq";
import StockIcon from "@/components/StockIcon";
import ProofStrip from "@/components/ProofStrip";

export const dynamic = "force-dynamic";

const WALLETS: [IconName, string][] = [
  ["w-coinbase", "Base Account"],
  ["w-metamask", "MetaMask"],
  ["w-rabby", "Rabby"],
  ["w-rainbow", "Rainbow"],
  ["w-phantom", "Phantom"],
];

function TokenLogo({ t, size = 40 }: { t?: TokenizedStock; size?: number }) {
  return (
    <span className="logo tk-logo" style={{ width: size, height: size }}>
      <span className="num tk-badge" style={{ fontSize: size * 0.32 }}>
        {t?.symbol.replace(/c$/, "").slice(0, 4) ?? "?"}
      </span>
      {t ? <StockIcon symbol={t.symbol} /> : null}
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
      <TokenLogo t={l.token} size={28} />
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
  const track = (items: ReactNode[], hidden = false) => (
    <div className="mq-track" aria-hidden={hidden || undefined}>
      {items}
      {items}
    </div>
  );

  return (
    <main>
      <div className="glowbg" style={{ position: "relative" }}>
        <div className="gridbg" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
        <header className="wrap" style={{ position: "relative", textAlign: "center", paddingTop: "clamp(40px, 9vw, 96px)", paddingBottom: 48 }}>
          <div
            className="r1"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              padding: "6px 14px",
              borderRadius: 999,
              border: "1px solid var(--line-hi)",
              background: "rgba(10,11,13,.03)",
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            <span className="live" />
            {t("home.boarding")} <Icon name="net-base" size={14} /> {t("home.onBase")}
          </div>
          <h1 className="disp r2" style={{ fontSize: "clamp(46px,7.4vw,84px)", lineHeight: 1.02, margin: "22px 0 0" }}>
            {t("home.title1")} <em>{t("home.title2")}</em>
          </h1>
          <p className="r3 muted" style={{ maxWidth: 620, margin: "22px auto 0", fontSize: 19 }}>
            {t("home.sub")}
          </p>
          <div className="r4" style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 34, flexWrap: "wrap" }}>
            <a href="/baskets" className="btn btn-blue">
              {t("home.cta1")}
            </a>
            <a href="/loop" className="btn btn-ghost">
              Loop a stock
            </a>
            <a href="/borrow" className="btn btn-ghost">
              {t("home.cta2")}
            </a>
          </div>
          <p className="r4" style={{ marginTop: 16 }}>
            <Link href="/learn" className="gate-help">
              New to stocks? Start with Learn
            </Link>
          </p>
          <ProofStrip />
          <div
            className="r4"
            style={{
              display: "flex",
              gap: 14,
              justifyContent: "center",
              alignItems: "center",
              marginTop: 28,
              color: "var(--g60)",
              fontSize: 13,
              flexWrap: "wrap",
            }}
          >
            <span>{t("home.worksWith")}</span>
            <span style={{ display: "inline-flex", gap: 8 }}>
              {WALLETS.map(([icon, name]) => (
                <span
                  key={name}
                  title={name}
                  role="img"
                  aria-label={name}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    border: "1px solid var(--line)",
                    background: "#fff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name={icon} size={22} />
                </span>
              ))}
            </span>
          </div>
        </header>

        <section id="routes" className="wrap" style={{ position: "relative", paddingBottom: 56, scrollMarginTop: 80 }}>
          <GatesBoard />
        </section>
      </div>

      <div className="mq" role="marquee" aria-label="Basket tokens and how Stock Port works">
        <div className="mq-band mq-b">
          {track(infoItems)}
          {track(infoItems, true)}
        </div>
        <div className="mq-band mq-a">
          {track(tickerItems)}
          {track(tickerItems, true)}
        </div>
      </div>

      <section className="wrap sec" style={{ paddingBottom: 8 }}>
        <div className="gate-head">
          <h2 className="disp gate-title">
            {t("home.guard1")} <em>{t("home.guard2")}</em>
          </h2>
          <p className="gate-sub">{t("home.guardSub")}</p>
        </div>
        <GuardAgent compact />
      </section>

      <section className="wrap sec" style={{ paddingBottom: 48 }}>
        <div className="gate-head">
          <h2 className="disp gate-title">
            {t("home.how1")} <em>{t("home.how2")}</em>
          </h2>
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
              <div className="step-title">{title}</div>
              <div className="step-body">{body}</div>
            </div>
          ))}
        </div>
      </section>

      <Faq />

    </main>
  );
}
