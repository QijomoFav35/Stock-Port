/** Landing page FAQ: the questions people ask before their first tx. Native <details>, so it works without JavaScript. */
import Link from "next/link";
import { getTr } from "@/lib/i18nServer";

export const QA: [string, string][] = [
  [
    "What is Stock Port?",
    "A port for tokenized stocks on Base. Buy stock baskets from $1, earn on them, loop them, borrow USDC without selling, and run a shared stock treasury for your community.",
  ],
  [
    "What are tokenized stocks?",
    "Tokens on Base, like TSLAc or NVDAc, issued by Coinbase. They track the stock's price. They give no shareholder or voting rights.",
  ],
  ["Who can use it?", "Anyone outside the US, the UK and other restricted regions. You need a wallet on Base, such as Base Account, MetaMask, Rabby, Rainbow or Phantom."],
  [
    "Does Stock Port hold my funds?",
    "No. Everything is self-custody. Stocks you buy land in your wallet. Stocks you borrow against stay under your own address. We never take custody and never ask for infinite approvals.",
  ],
  [
    "How do I sell and cash out?",
    "Open Trade and pick the Sell tab. Sell a whole basket or one stock, 25% to Max, and the USDC lands in your own wallet in one batch. The sale has a minimum set from the Chainlink reference price, so if the pool pays less, it reverts and nothing moves. To move it out, use Send in your Portfolio to send the USDC to another wallet or to your exchange's deposit address on Base.",
  ],
  [
    "How does borrowing work?",
    "You deposit tokenized stocks and borrow USDC against them. There is no due date, interest just adds up until you repay. If prices fall too far, part of your collateral can be liquidated, so keep an eye on your health factor.",
  ],
  [
    "What is Loan Guard?",
    "US markets close for the weekend, and prices can jump at Monday's open. Loan Guard repays part of your loan from a USDC reserve you set, before that gap, under rules you choose onchain. You can turn it off any time.",
  ],
  [
    "What are Communities?",
    "A memecoin community with a shared stock treasury. Coin fees flow into a stock basket that keeps earning, and the community can borrow USDC against it instead of selling.",
  ],
  ["What does it cost?", "Loop charges 0.3% when you open. Perps charge 0.05% on market opens and closes. Everything else has no Stock Port fee. You pay interest if you borrow, the pool fee when you buy, and gas, usually a few cents."],
];

export default async function Faq() {
  const tr = await getTr();
  return (
    <section id="faq" className="wrap sec" style={{ paddingBottom: 48, scrollMarginTop: "var(--nav-h)" }}>
      <div className="gate-head" style={{ textAlign: "center" }}>
        <h2 className="disp gate-title">{tr("Frequently asked questions")}</h2>
      </div>
      <div className="faq">
        {QA.map(([q, a]) => (
          <details key={q}>
            <summary>{tr(q)}</summary>
            <p>{tr(a)}</p>
          </details>
        ))}
      </div>
      <p className="muted" style={{ textAlign: "center", fontSize: 14, marginTop: 16 }}>{tr("More in the")}{" "}<Link href="/docs">{tr("docs")}</Link>.
      </p>
    </section>
  );
}
