import Link from "next/link";
import GateHead from "@/components/GateHead";
import Guardrails from "@/components/Guardrails";
import MoneyFlow from "@/components/MoneyFlow";

export const metadata = {
  title: "Risks · Stock Port",
  description: "What can go wrong with tokenized stocks, Aave loans and Stock Port, in plain words.",
};

const RISKS: { h: string; p: string; link?: [string, string] }[] = [
  { h: "Prices fall", p: "Tokenized stocks follow real stock prices. A basket can lose value, and past returns say nothing about the future." },
  {
    h: "Weekend gaps",
    p: "Tokens trade 24/7, but the US market is closed from Friday's close to Monday's open. The reference price waits at Friday's close, then can jump at the open.",
    link: ["/learn/weekends-and-the-monday-gap", "Read the weekend gap guide"],
  },
  {
    h: "Liquidation",
    p: "If you borrow and your stock falls, your Aave health drops. At 1.00 Aave can sell part of your collateral, with a penalty. Loan Guard only repays from the reserve you funded, so a big gap can still liquidate you.",
    link: ["/protect#guard", "Set up Loan Guard"],
  },
  {
    h: "Stock perps",
    p: "Leverage multiplies losses as well as gains. At 5x, a move of less than 20% against you can take your whole margin, and prices can jump past a stop loss. Funding is charged while a position is open. Trades run on Veranta's contracts, and winners are paid from its USDC pool, so you also depend on both.",
    link: ["/docs#perps", "How stock perps work"],
  },
  { h: "Thin pools", p: "Stock pools on Base are small next to the real stock market. Big trades move the price. We cap slippage against the Chainlink price and pause buys when a pool drifts too far, so a trade can be refused." },
  { h: "Reference price", p: "Contracts price stocks from Chainlink NAV feeds. If a feed is late or wrong, trades can be refused or loans priced off." },
  { h: "Smart contracts", p: "Stock Port contracts are verified on Basescan and have had internal reviews, not a third-party audit. Aave, Aerodrome and the token contracts carry their own risks." },
  { h: "Bridges", p: "Bridging to Base goes through LI.FI and the bridge it picks, not Stock Port contracts. A bridge can be slow, send your money back or fail. Try a small amount first." },
  { h: "Agents", p: "An agent you connect can only do what its onchain limits allow (Spend Agent caps, AutoPilot rules), but within those limits it acts without asking each time. Set small limits first." },
  { h: "Not shares", p: "Tokenized stocks track a reference price. They give no voting rights, and they are not available to persons in the US, UK or other restricted regions." },
];

export default function RisksPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="R1"
          label="Risks"
          title={
            <>
              Know the risks <em>before you start.</em>
            </>
          }
          sub="What can go wrong with each feature, and how we limit it."
        />
        <div style={{ display: "grid", gap: 12 }}>
          {RISKS.map((r) => (
            <div key={r.h} className="card pad">
              <h2 style={{ fontSize: "clamp(18px, 4.4vw, 20px)", margin: 0 }}>{r.h}</h2>
              <p className="muted" style={{ margin: "8px 0 0" }}>{r.p}</p>
              {r.link && (
                <p style={{ margin: "8px 0 0", fontWeight: 600 }}>
                  <Link href={r.link[0]}>{r.link[1]} →</Link>
                </p>
              )}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 24 }}>
          <Guardrails />
        </div>
        <div id="flow" style={{ marginTop: 56 }}>
          <GateHead
            label="The Stack"
            title={
              <>
                The stack behind <em>every loan.</em>
              </>
            }
            sub="Who holds your assets, and what each contract can do."
          />
          <MoneyFlow />
        </div>
      </section>
    </main>
  );
}
