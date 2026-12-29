/**
 * /borrow: where your money goes in a Stock Port loan, one layer per part, with the contract each one runs on.
 * Every claim here matches the contracts: LoanGuardV2.sol and WeekendStopV2.sol headers, and the docs' borrowing section.
 */
import { AAVE_SPOKE } from "@/lib/aave";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { WEEKEND_STOP } from "@/lib/weekendStop";
import { getTr } from "@/lib/i18nServer";

type Layer = { name: string; tag?: string; body: string; contract?: string };

const LAYERS: Layer[] = [
  {
    name: "Your wallet",
    body: "Holds your assets and signs transactions. You receive USDC here.",
  },
  {
    name: "Stock Port",
    body: "Builds each transaction for you to review and sign. No unlimited approvals.",
  },
  {
    name: "Aave V4",
    body: "While a loan is open, your collateral is locked in Aave's smart contracts. Below health 1.00, collateral can be sold to repay the loan.",
    contract: AAVE_SPOKE,
  },
  {
    name: "Loan Guard",
    tag: "Optional",
    body: "Holds your USDC reserve and repays part of the loan before liquidation. Withdraw anytime. No owner and no admin key.",
    contract: LOAN_GUARD,
  },
  {
    name: "Weekend Stop",
    tag: "Optional",
    body: "Only while markets are closed, after Loan Guard. Sells part of your collateral to repay part of the loan.",
    contract: WEEKEND_STOP,
  },
  {
    name: "Base",
    body: "Deposits, loans, repayments and liquidations are recorded onchain.",
  },
];

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;

export default async function MoneyFlow() {
  const tr = await getTr();
  return (
    <ol className="flow" aria-label={tr("Where your money goes in a Stock Port loan")}>
      {/* An optional layer whose contract isn't set on this site isn't live here, so it isn't shown. */}
      {LAYERS.filter((l) => !l.tag || l.contract).map((l) => (
        <li key={l.name} className="card flow-layer">
          <div className="flow-head">
            <span className="flow-name">{tr(l.name)}</span>
            {l.tag && (
              <span className="tag" style={{ fontSize: 11, padding: "3px 9px" }}>
                {tr(l.tag)}
              </span>
            )}
            {l.contract && (
              <a href={`https://basescan.org/address/${l.contract}`} target="_blank" rel="noreferrer" className="mono flow-addr" title={tr(l.contract)}>
                {short(l.contract)}
              </a>
            )}
          </div>
          <p className="flow-body">{tr(l.body)}</p>
        </li>
      ))}
    </ol>
  );
}
