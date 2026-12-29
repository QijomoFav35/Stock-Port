/**
 * Site languages, the same six as base.org. The choice lives in the sp_lang cookie, so pages come from the server in
 * the right language. Without a choice, the browser's language decides.
 *
 * Every text is written in English in the code and passed through tr(). The translations are in lib/lang/<code>.json,
 * with the English text as the key. A text without a translation shows in English. `npm run check-lang` lists those.
 * {0}, {1} stand for the parts that change: "Minimum is {0}" also finds "Minimum is $1".
 * Tickers, amounts, addresses and names stay as they are.
 */
import { createElement, Fragment, type ReactNode } from "react";

export const LANGS = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português (Brasil)" },
  { code: "zh", label: "简体中文" },
  { code: "fr", label: "Français" },
  { code: "tr", label: "Türkçe" },
] as const;
export type Lang = (typeof LANGS)[number]["code"];
export const LANG_COOKIE = "sp_lang";
export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.code === v);
/** English text → translation. */
export type Phrases = Record<string, string>;

/** Short names for texts used in several places. */
const en = {
  "nav.markets": "Markets",
  "nav.loop": "Loop",
  "nav.loan": "Portfolio",
  "nav.learn": "Learn",
  "nav.agents": "AI Agents",
  "nav.baskets": "Trade",
  "nav.stats": "Onchain stats",
  "nav.more": "More",
  "nav.borrowShort": "Borrow",
  "nav.earn": "Earn",
  "nav.docs": "Docs",
  "nav.swap": "Swap and bridge",
  "nav.perps": "Stock perps",
  "nav.next": "Roadmap",
  "nav.activity": "Activity",
  "nav.insights": "Insights",
  "nav.protect": "Loan Guard",
  "menu.grow": "Borrow and earn",
  "menu.auto": "Automations",
  "nav.autopilot": "AutoPilot",
  "nav.sweep": "Sweep",
  "menu.do": "Explore",
  "menu.learn": "Resources",
  "foot.builtOn": "Built on Base",
  "foot.privacy": "Privacy",
  "foot.language": "Language",
  "home.title": "Your port of entry to tokenized stocks.",
  "home.sub": "Trade tokenized stocks 24/7 on Base, from $1.",
  "home.cta1": "Explore stocks",
  "home.worksWith": "Works with",
  "home.insights": "Market catalysts",
  "home.insightsAll": "See all insights",
  "home.discover": "Discover stocks",
  "home.how1": "How it works",
  "home.s1t": "Connect your wallet",
  "home.s1d": "Your keys never leave your wallet.",
  "home.s2t": "Trade and borrow",
  "home.s2d": "Buy a basket, earn on it, loop it, or borrow USDC against it with Loan Guard on.",
  "home.s3t": "Verify onchain",
  "home.s3d": "Every tx links to Basescan and shows on our public stats.",
  "clock.closed": "Market closed",
  "clock.open": "Market open",
  "clock.closedLine": "The reference price (NAV) is frozen for {left} more, and can jump at once when it resumes.",
  "clock.openLine": "The reference price (NAV) is live. The next market close is in {left}.",
  "clock.pre": "Pre-market",
  "clock.after": "After hours",
  "clock.opensLine": "US stocks open in {left}. You can still trade them on Base.",
  "clock.onDuty": "Set a weekend trigger →",
  "clock.guard": "Guard your loan →",
  "borrow.label": "Borrow",
  "borrow.title1": "Borrow against your stocks",
  "borrow.title2": "without selling them.",
  "borrow.sub": "USDC against 15 tokenized stocks. Repay anytime.",
  "borrow.hold": "Borrow",
  "borrow.repayTab": "Repay",
  "borrow.buy": "Buy and borrow",
  "borrow.safeMax": "Safe max {amount}",
  "borrow.healthAfter": "Health factor after",
  "borrow.noLoan": "No loan",
  "borrow.safe": "Safe",
  "borrow.watch": "Watch",
  "borrow.atRisk": "At risk",
  "mkt.label": "Markets",
  "mkt.title1": "Every stock we trade.",
  "mkt.ready": "USDC ready to borrow",
  "mkt.rate": "Borrow rate",
  "mkt.rateSub": "Base rate. A risk premium can apply per loan",
  "mkt.floor": "Minimum health factor",
  "mkt.floorSub": "A new loan survives a {pct}% drop",
  "mkt.price": "Price",
  "mkt.gap": "Premium / discount",
  "mkt.depth": "Liquidity",
  "mkt.per100": "Borrow per $100",
  "mkt.ltv": "liquidation at {pct}% LTV",
  "mkt.borrow": "Borrow",
  "mkt.closedLoans": "Not open for loans",
  "mkt.note": "Borrow per $100 is what you can take at our minimum health factor of {min}.",
  "foot.disclaimer": "Not available in the US, UK or other restricted regions. Tokenized stocks track a reference price and grant no shareholder or voting rights in the underlying companies. Reference prices are not execution prices. Past results don't predict future ones. Not investment advice.",
} as const;

export type Key = keyof typeof en;
export type T = (key: Key, vars?: Record<string, string | number>) => string;
export type Tr = {
  /** A text in the visitor's language. Anything that isn't a known text comes back as it was. */
  <V>(value: V): V;
  /** A sentence with changing parts or links in it: rich("Read the {0} first", <Link/>). */
  rich: (text: string, ...parts: ReactNode[]) => ReactNode;
};

const fill = (text: string, part: (n: number) => ReactNode) => text.split(/\{(\d+)\}/).map((s, i) => (i % 2 ? part(Number(s)) : s));

export function makeTr(phrases?: Phrases): Tr {
  type Pattern = { test: RegExp; order: number[]; to: string; size: number };
  let patterns: Pattern[] | undefined;
  const seen = new Map<string, string>();
  const load = () =>
    Object.entries(phrases!)
      .filter(([k]) => /\{\d+\}/.test(k))
      .map(([k, to]) => ({
        test: new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d+\}/g, "(.+?)")}$`, "s"),
        order: [...k.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])),
        to,
        size: k.replace(/\{\d+\}/g, "").length,
      }))
      // The most exact sentence first. A key that is nearly all blanks would match anything.
      .filter((p) => p.size > 3)
      .sort((a, b) => b.size - a.size);
  const find = (text: string): string => {
    const known = phrases![text];
    if (known !== undefined) return known;
    if (!/\p{L}{2}/u.test(text)) return text;
    const before = seen.get(text);
    if (before !== undefined) return before;
    let out = text;
    for (const p of (patterns ??= load())) {
      const m = p.test.exec(text);
      if (!m) continue;
      out = fill(p.to, (n) => phrases![m[p.order.indexOf(n) + 1]] ?? m[p.order.indexOf(n) + 1]).join("");
      break;
    }
    if (seen.size > 2000) seen.clear();
    seen.set(text, out);
    return out;
  };
  const tr = (<V,>(value: V): V => (phrases && typeof value === "string" ? (find(value) as V) : value)) as Tr;
  tr.rich = (text, ...parts) => createElement(Fragment, null, ...fill(phrases?.[text] ?? text, (n) => tr(parts[n])));
  return tr;
}

export function makeT(tr: Tr): T {
  return (key, vars) => {
    let s: string = tr(en[key]);
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

/** The first language of the browser that the site has. */
export function browserLang(accept: string | null): Lang {
  const wanted = (accept ?? "")
    .split(",")
    .map((x) => ({ code: x.trim().slice(0, 2).toLowerCase(), q: Number(/;q=([\d.]+)/.exec(x)?.[1] ?? 1) }))
    .sort((a, b) => b.q - a.q);
  return wanted.map((w) => w.code).find(isLang) ?? "en";
}

/** Language tag for <html lang>. */
export const htmlLang = (lang: Lang) => (lang === "zh" ? "zh-CN" : lang === "pt" ? "pt-BR" : lang);
