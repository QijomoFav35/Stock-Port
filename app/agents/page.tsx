import AgentTabs from "@/components/AgentTabs";
import BankrCard from "@/components/BankrCard";
import Link from "next/link";
import GateHead from "@/components/GateHead";
import CopyBox from "@/components/CopyBox";
import { SERVICES, usdPrice } from "@/lib/agentServices";
import { X402_ON } from "@/lib/x402";

export const metadata = {
  title: "Connect your AI agent · Stock Port",
  description: "Stock Port MCP server: any MCP-capable AI agent can read markets and get ready-to-sign Base txs for baskets, loans, Loan Guard and the Spend Agent.",
};

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";

/** The tools /api/mcp answers to, grouped by what they can do. */
const GROUPS: { title: string; note: string; tools: [string, string][] }[] = [
  {
    title: "Read",
    note: "Nothing to sign.",
    tools: [
      ["stockport_markets", "Pool price vs NAV, gap %, pool depth, market open or closed"],
      ["stockport_scan", "Baskets ranked right now by gap risk, yield and depth"],
      ["stockport_baskets", "Every themed basket and its weights"],
      ["stockport_stats", "Public usage, counted by Builder Code"],
    ],
  },
  {
    title: "Trade, free",
    note: "Returns txs only. It never signs and never holds your keys.",
    tools: [
      ["stockport_buy_basket", "Ready-to-sign txs to buy a basket with USDC"],
      ["stockport_buy_stock", "Ready-to-sign txs to buy one stock with USDC"],
      ["stockport_sell", "Ready-to-sign txs to sell a stock or basket for USDC"],
      ["stockport_loan", "Loan status, or txs to borrow, top up or repay"],
      ["stockport_loan_guard", "Loan Guard status, or txs to turn it on, fund or withdraw"],
      ["stockport_spend", "The Spend Agent payment: borrow and pay, never sell"],
    ],
  },
];

export default function AgentsPage() {
  const url = `${SITE}/api/mcp`;
  const config = JSON.stringify({ mcpServers: { "stock-port": { type: "http", url } } }, null, 2);

  const faq: [string, React.ReactNode][] = [
    ["Do I need an API key?", "No. The server is public."],
    ["Can the agent move my funds?", "No. Stock Port only prepares txs. The wallet you give your agent signs them, so the agent can spend what is in that wallet and nothing else."],
    ["What does it cost?", "Trading tools are free. Paid data costs the price shown above, per request."],
    ["Which AI apps work?", "Any MCP client, such as Cursor."],
  ];

  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="AI"
          label="AI Agents"
          title={
            <>
              Connect your AI agent <em>to Stock Port.</em>
            </>
          }
          sub="A public MCP server. Your agent reads the market and gets ready-to-sign Base txs. It never gets your keys: your wallet signs after you approve."
        />
        <AgentTabs on="/agents" />

        <div className="card pad">
          <div className="card-title">Tell your agent</div>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 12px" }}>
            Paste this into any AI agent. It reads the guide, connects itself and can start right away.
          </p>
          <CopyBox mono={false} text={`Read ${SITE}/AGENTS.md and set up Stock Port. Then tell me what Nvidia is trading at.`} />
          <p className="muted" style={{ fontSize: 14, margin: "20px 0 12px" }}>
            Or install it as a skill:
          </p>
          <CopyBox text={`npx skills add ${SITE}`} />
          <details className="fold" style={{ marginTop: 16 }}>
            <summary>Add the MCP server yourself</summary>
            <CopyBox text={config} />
          </details>
        </div>

        <div id="services" className="card pad" style={{ marginTop: 16 }}>
          <div className="card-title">What agents pay for</div>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 8px" }}>
            {X402_ON ? "Paid per request in USDC on Base over x402. No sign-up. Charged only when an answer is ready." : "Paid per request in USDC on Base over x402. Payments aren't switched on yet."}
          </p>
          {SERVICES.map((x) => (
            <div key={x.id} className="service">
              <span>
                <strong style={{ display: "block" }}>{x.name}</strong>
                <span className="muted">{x.description}.</span>
              </span>
              <span className="num" style={{ fontWeight: 600, flex: "none" }}>
                {usdPrice(x)}
              </span>
            </div>
          ))}
          <p className="next-links" style={{ marginTop: 14 }}>
            <a href="/openapi.json">OpenAPI file</a>
            <a href="/AGENTS.md">Guide for agents</a>
          </p>
        </div>

        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="card-title">What your agent can do</div>
          {GROUPS.map((g) => (
            <div key={g.title} style={{ marginTop: 18 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 15 }}>{g.title}</strong>
                <span className="muted" style={{ fontSize: 13 }}>{g.note}</span>
              </div>
              <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                {g.tools.map(([n, d]) => (
                  <div key={n} className="rule" style={{ minHeight: 44, fontSize: 14, gap: 12, flexWrap: "wrap" }}>
                    <span className="num">{n}</span>
                    <span className="muted">{d}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div id="x" style={{ marginTop: 16 }}>
          <BankrCard site={SITE} />
        </div>

        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="card-title">Questions</div>
          <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
            {faq.map(([q, a]) => (
              <div key={q}>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{q}</div>
                <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>
                  {a}
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="muted" style={{ fontSize: 12, marginTop: 20 }}>
          Not available to persons in the US, UK or other restricted regions.
        </p>
      </section>
    </main>
  );
}
