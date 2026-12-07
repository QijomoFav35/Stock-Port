/**
 * /borrow: where your money goes in a Stock Port loan, one layer per part, with the contract each one runs on.
 * Every claim here matches the contracts: LoanGuardV2.sol and WeekendStop.sol headers, and the docs' borrowing section.
 */
import { AAVE_SPOKE } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { WEEKEND_STOP } from "@/lib/weekendStop";

type Layer = { name: string; tag?: string; body: string; contract?: string };

const LAYERS: Layer[] = [
  {
    name: "Your wallet",
    body: "Holds your stocks and USDC. Every step needs your signature, and the USDC you borrow lands here.",
  },
  {
    name: "Stock Port",
    body: "Builds each transaction in your browser and shows it to you before you sign. Stock Port holds no funds and asks only for exact approvals.",
  },
  {
    name: "Aave V4",
    body: "The stocks you deposit sit here as collateral, and your USDC loan comes from here. If your health falls below 1.00, anyone can liquidate part of the position.",
    contract: AAVE_SPOKE,
  },
  {
    name: "Loan Guard",
    tag: "Optional",
    body: "Holds the USDC reserve you add. It can repay your Aave loan, pay up to $0.50 to whoever triggers it, or send the reserve back to you. The contract has no owner or admin key.",
    contract: LOAN_GUARD,
  },
  {
    name: "Weekend Stop",
    tag: "Optional",
    body: "Acts only while the market is closed, after your Loan Guard reserve. If the weekend pool price puts the loan in danger, it sells some of your stock to repay part of the debt. It holds nothing between calls.",
    contract: WEEKEND_STOP,
  },
  {
    name: "Base",
    body: "Every deposit, loan, repayment and liquidation is a transaction on Base that you can look up on Basescan.",
  },
];

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;

export default function MoneyFlow() {
  return (
    <ol className="flow" aria-label="Where your money goes in a Stock Port loan">
      {/* An optional layer whose contract isn't set on this site isn't live here, so it isn't shown. */}
      {LAYERS.filter((l) => !l.tag || l.contract).map((l) => (
        <li key={l.name} className="card flow-layer">
          <div className="flow-head">
            <span className="flow-name">{l.name}</span>
            {l.tag && (
              <span className="tag" style={{ fontSize: 11, padding: "3px 9px" }}>
                {l.tag}
              </span>
            )}
            {l.contract && (
              <a href={`https://basescan.org/address/${l.contract}`} target="_blank" rel="noreferrer" className="num flow-addr" title={l.contract}>
                {short(l.contract)}
              </a>
            )}
          </div>
          <p className="flow-body">{l.body}</p>
        </li>
      ))}
    </ol>
  );
}
