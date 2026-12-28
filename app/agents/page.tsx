import AgentTabs from "@/components/AgentTabs";
import BankrCard from "@/components/BankrCard";
import JsonLd from "@/components/JsonLd";
import GateHead from "@/components/GateHead";
import CopyBox from "@/components/CopyBox";
import { SERVICES, usdPrice } from "@/lib/agentServices";
import { X402_ON } from "@/lib/x402";

export const metadata = {
  title: "Connect your AI agent · Stock Port",
  description: "Stock Port MCP server: any MCP-capable AI agent can read markets and get ready-to-sign Base txs for baskets, loans, Loan Guard and the Spend Agent.",
};

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";

export default function AgentsPage() {
  const url = `${SITE}/api/mcp`;
  const config = JSON.stringify({ mcpServers: { "stock-port": { type: "http", url } } }, null, 2);

  /** Plain facts, so an agent that lands on this page can start from here. */
  const facts: [string, React.ReactNode][] = [
    ["MCP server", <code key="u">{url}</code>],
    ["Type", "Streamable HTTP, POST"],
    ["API key", "None"],
    ["Network", "Base, chain ID 8453"],
    ["Signing", "Your own wallet. Stock Port returns unsigned transactions"],
    ["Guide for agents", <a key="g" href="/AGENTS.md">{SITE}/AGENTS.md</a>],
    ["Commands", <a key="c" href="/docs#mcp">{SITE}/docs#mcp</a>],
    ["Paid data, OpenAPI", <a key="o" href="/openapi.json">{SITE}/openapi.json</a>],
    ["Site index for AI", <a key="l" href="/llms.txt">{SITE}/llms.txt</a>],
  ];

  const faq: [string, React.ReactNode][] = [
    ["Can the agent move my funds?", "No. Stock Port only prepares txs. The wallet you give your agent signs them, so the agent can spend what is in that wallet and nothing else."],
    ["What does it cost?", "Trading tools are free. Paid data costs the price shown above, per request."],
    ["Which AI apps work?", "Any MCP client, such as Cursor."],
  ];

  return (
    <main className="glowbg">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebAPI",
          name: "Stock Port MCP server",
          description: metadata.description,
          url,
          documentation: `${SITE}/AGENTS.md`,
          provider: { "@type": "Organization", name: "Stock Port", url: SITE },
          isAccessibleForFree: true,
        }}
      />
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
          <h2 className="card-title">Tell your agent</h2>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 12px" }}>
            Paste this into any AI agent. It reads the guide, connects itself and can start right away.
          </p>
          <CopyBox main mono={false} text={`Read ${SITE}/AGENTS.md and set up Stock Port. Then tell me what Nvidia is trading at.`} />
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
          <h2 className="card-title">What agents pay for</h2>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 8px" }}>
            {X402_ON ? "Paid per request in USDC on Base over x402. No sign-up. Charged only when an answer is ready." : "Paid per request in USDC on Base over x402. Payments aren't switched on yet."}
          </p>
          {SERVICES.map((x) => (
            <div key={x.id} className="service">
              <div>
                <h3 style={{ margin: 0, font: "inherit", fontWeight: 600 }}>{x.name}</h3>
                <span className="muted">{x.description}.</span>
              </div>
              <span className="num" style={{ fontWeight: 600, flex: "none" }}>
                {usdPrice(x)}
              </span>
            </div>
          ))}
        </div>

        <div id="server" className="card pad" style={{ marginTop: 16 }}>
          <h2 className="card-title">Server details</h2>
          <dl className="facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div id="x" style={{ marginTop: 16 }}>
          <BankrCard site={SITE} />
        </div>

        <div className="card pad" style={{ marginTop: 16 }}>
          <h2 className="card-title">Questions</h2>
          <div style={{ display: "grid", gap: 14, marginTop: 12 }}>
            {faq.map(([q, a]) => (
              <div key={q}>
                <h3 style={{ margin: 0, font: "inherit", fontWeight: 600, fontSize: 15 }}>{q}</h3>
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
