import AgentTabs from "@/components/AgentTabs";
import BankrCard from "@/components/BankrCard";
import Link from "next/link";
import GateHead from "@/components/GateHead";
import { PAYWALL_ON, PAYWALL_PRICE } from "@/lib/paywall";
import { X402_ON } from "@/lib/x402";

export const metadata = {
  title: "Connect your AI agent · Stock Port",
  description: "Stock Port MCP server: any MCP-capable AI agent can read markets and get ready-to-sign Base txs for baskets, loans, Loan Guard and the Spend Agent.",
};

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";

/** The 9 tools /api/mcp answers to, grouped by what they can do. */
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
    title: "Act, you sign",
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
  {
    title: "Paid",
    note: "Pays per request over x402.",
    tools: [["stockport_gap_brief_offer", "Price and memo for the paid Monday gap brief"]],
  },
];

export default function AgentsPage() {
  const url = `${SITE}/api/mcp`;
  const config = JSON.stringify({ mcpServers: { "stock-port": { type: "http", url } } }, null, 2);
  const briefOn = X402_ON || PAYWALL_ON;
  const price = `$${(Number(PAYWALL_PRICE) / 1e6).toFixed(2)}`;

  const faq: [string, React.ReactNode][] = [
    ["Do I need an API key?", "No. The server is public."],
    ["Can the agent move my funds?", "No. It only prepares txs. Your wallet signs every one after you approve it."],
    ...(briefOn ? ([["What does the brief cost?", `${price} in USDC per request.`]] as [string, React.ReactNode][]) : []),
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
          <div className="card-title">Connect in one step</div>
          <p className="muted" style={{ fontSize: 14, margin: "8px 0 12px" }}>
            Works with any MCP client, such as Cursor. Streamable HTTP, no API key.
          </p>
          <pre className="mono" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: "0 0 12px", fontSize: 14 }}>{url}</pre>
          <pre className="mono soft" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", padding: 14, borderRadius: 14, fontSize: 13, margin: 0 }}>{config}</pre>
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

        {briefOn && (
          <div className="card pad" style={{ marginTop: 16 }}>
            <div className="card-title">Pay per request: the Monday gap brief</div>
            <p className="muted" style={{ fontSize: 14, margin: "8px 0 0" }}>
              Pool price vs NAV for every Stock Port stock, ranked by gap risk. <strong style={{ color: "var(--ink)" }}>{price} in USDC</strong> per request.
            </p>
            {X402_ON && (
              <ol style={{ margin: "14px 0 0", paddingLeft: 20, display: "grid", gap: 8, fontSize: 15 }}>
                <li>
                  The agent asks <span className="num">/api/brief</span> and gets a 402 with the price.
                </li>
                <li>It signs a USDC payment and asks again with the payment header.</li>
                <li>Stock Port checks the payment before it sends the brief.</li>
                <li>The payment settles on Base and the brief comes back.</li>
              </ol>
            )}
            {PAYWALL_ON && (
              <p className="muted" style={{ fontSize: 14, marginBottom: 0 }}>
                {X402_ON ? "Or pay" : "Pay"} with the <Link href="/agent">Spend Agent</Link>: USDC borrowed against your stocks, no selling.
              </p>
            )}
          </div>
        )}

        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="card-title">Keep your agent on a leash</div>
          <ul style={{ margin: "12px 0 0", paddingLeft: 20, display: "grid", gap: 8, fontSize: 15 }}>
            <li>Your wallet approves every trade. The server only prepares txs.</li>
            <li>Approvals are exact, never unlimited.</li>
            <li>
              The <Link href="/agent">Spend Agent</Link> checks your limits onchain on every payment: per-payment limit, daily limit, health floor, approved payees and
              your Aave borrow allowance.
            </li>
            <li>
              <Link href="/protect#guard">Loan Guard</Link> repays part of your loan before liquidation.
            </li>
          </ul>
        </div>

        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="card-title">How a trade runs</div>
          <ol style={{ margin: "12px 0 0", paddingLeft: 20, display: "grid", gap: 8, fontSize: 15 }}>
            <li>
              The agent reads with <span className="num">stockport_markets</span> or <span className="num">stockport_scan</span>.
            </li>
            <li>It asks an action tool for the txs. Each one carries the Stock Port Builder Code.</li>
            <li>You see what it will do and approve. Your wallet signs and sends the txs in order.</li>
            <li>
              It shows up on <Link href="/stats">Onchain stats</Link>, verifiable on Basescan.
            </li>
          </ol>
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
