/** Landing page FAQ: the questions people ask before their first tx. Native <details>, so it works without JavaScript. */
import Link from "next/link";

const QA: [string, string][] = [
  [
    "What is Stock Port?",
    "A port for tokenized stocks on Base. Buy themed stock baskets from $5, lend them on Aave to earn, borrow USDC against them without selling, protect the loan with Loan Guard, and run a crew treasury for your community.",
  ],
  [
    "What are tokenized stocks?",
    "Tokens on Base, like TSLAc or NVDAc, issued by Coinbase. They track the stock's price through a Chainlink reference. They give no shareholder or voting rights.",
  ],
  ["Who can use it?", "Anyone outside the US, the UK and other restricted regions. You need a wallet on Base, such as Base Account, MetaMask, Rabby, Rainbow or Phantom."],
  [
    "Does Stock Port hold my funds?",
    "No. Everything is self-custody. Stocks you buy land in your wallet. Stocks you borrow against sit in Aave's contract under your address. We never take custody and never ask for infinite approvals.",
  ],
  [
    "How does borrowing work?",
    "You supply tokenized stocks on Aave V4 and borrow USDC against them. There is no due date, interest just adds up until you repay. If prices fall too far, part of your collateral can be liquidated, so keep an eye on your health factor.",
  ],
  [
    "What is Loan Guard?",
    "US markets close for the weekend, and prices can jump at Monday's open. Loan Guard repays part of your loan from a USDC reserve you set, before that gap, under rules you choose onchain. You can turn it off any time.",
  ],
  [
    "What are Crews?",
    "A crew is a community with a shared stock treasury. Coin fees flow into a stock basket that keeps earning, and the crew can borrow USDC against it instead of selling.",
  ],
  ["What does it cost?", "Stock Port charges no fee. You pay Aave's interest if you borrow, the pool fee when you buy, and Base gas, usually a few cents."],
];

export default function Faq() {
  return (
    <section id="faq" className="wrap sec" style={{ paddingBottom: 48, scrollMarginTop: "var(--nav-h)" }}>
      <div className="gate-head" style={{ textAlign: "center" }}>
        <h2 className="disp gate-title">
          Questions, <em>answered.</em>
        </h2>
      </div>
      <div className="faq">
        {QA.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
      <p className="muted" style={{ textAlign: "center", fontSize: 14, marginTop: 16 }}>
        More in the <Link href="/docs">docs</Link>. Not financial advice.
      </p>
    </section>
  );
}
