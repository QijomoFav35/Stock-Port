import AgentTabs from "@/components/AgentTabs";
import Link from "next/link";
import GateHead from "@/components/GateHead";

export const metadata = {
  title: "Connect your AI agent · Stock Port",
  description: "Stock Port MCP server: any MCP-capable AI agent can read markets and get ready-to-sign Base txs for baskets, Aave V4 loans, Loan Guard and the Spend Agent.",
};

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";

const TOOLS: [string, string][] = [
  ["stockport_markets", "Pool price vs NAV, gap %, pool depth, market open or closed"],
  ["stockport_scan", "Baskets ranked right now by gap risk, Aave yield and pool depth"],
  ["stockport_baskets", "Every themed basket and its weights"],
  ["stockport_buy_basket", "Ready-to-sign txs to buy a basket with USDC, minimum out from Chainlink"],
  ["stockport_loan", "Aave V4 loan status, or txs to borrow, top up or repay"],
  ["stockport_loan_guard", "Loan Guard status, or txs to turn it on, fund or withdraw"],
  ["stockport_spend", "The Spend Agent payment: borrow and pay, never sell"],
  ["stockport_gap_brief_offer", "Price and memo for the paid Monday gap brief"],
  ["stockport_stats", "Public usage, counted by Builder Code"],
];

export default function AgentsPage() {
  const url = `${SITE}/api/mcp`;
  const config = JSON.stringify({ mcpServers: { "stock-port": { type: "http", url } } }, null, 2);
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
          <div className="eyebrow">Server</div>
          <pre className="num" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: "12px 0 0", fontSize: 14 }}>{url}</pre>
          <p className="muted" style={{ fontSize: 14 }}>Streamable HTTP, no API key. Add it to any MCP client:</p>
          <pre className="num soft" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", padding: 14, borderRadius: 14, fontSize: 13, margin: 0 }}>{config}</pre>
        </div>
        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="eyebrow">Tools</div>
          <div style={{ display: "grid", gap: 6, marginTop: 12 }}>
            {TOOLS.map(([n, d]) => (
              <div key={n} className="rule" style={{ minHeight: 44, fontSize: 14, gap: 12, flexWrap: "wrap" }}>
                <span className="num">{n}</span>
                <span className="muted">{d}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="eyebrow">How a trade runs</div>
          <ol style={{ margin: "12px 0 0", paddingLeft: 20, display: "grid", gap: 8, fontSize: 15 }}>
            <li>The agent reads with <span className="num">stockport_markets</span> or <span className="num">stockport_scan</span>.</li>
            <li>It asks an action tool for the txs. Each one carries the Stock Port Builder Code.</li>
            <li>You see what it will do and approve. Your wallet signs and sends the txs in order.</li>
            <li>It shows up on <Link href="/stats">Onchain stats</Link>, verifiable on Basescan.</li>
          </ol>
          <p className="muted" style={{ fontSize: 14 }}>
            Want an agent to pay bills from a loan instead of selling? Set its limits on <Link href="/agent">Spend Agent</Link>. Not available to persons in the US, UK
            or other restricted regions.
          </p>
        </div>
      </section>
    </main>
  );
}
