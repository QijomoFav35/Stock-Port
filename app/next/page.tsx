import type { Metadata } from "next";
import GateHead from "@/components/GateHead";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { WEEKEND_STOP } from "@/lib/weekendStop";
import { AUTOPILOT } from "@/lib/autopilotContract";

export const metadata: Metadata = {
  title: "Roadmap · Stock Port",
  description: "What we're shipping next on Stock Port: Telegram alerts, Safety Net and more.",
};

type Item = { tag: "Live" | "Next" | "Soon"; title: string; body: string };

const ITEMS: Item[] = [
  { tag: "Live", title: "Borrow against your stocks", body: "Deposit any of 15 tokenized stocks and borrow USDC on Aave V4 in one tx. Live health and liquidation price." },
  { tag: "Live", title: "Themed baskets and Rotate", body: "Buy Big 7, AI Bubble, Port Elon and more from $1, and rotate between them in one tx." },
  { tag: LOAN_GUARD ? "Live" : "Next", title: "Loan Guard", body: "A USDC reserve that pays down your Aave loan before liquidation, stricter over the weekend, before the Monday open. Repay-only contract, no owner, anyone can trigger it." },
  { tag: WEEKEND_STOP ? "Live" : "Next", title: "Weekend Stop", body: "Protects a loan while the US market is closed, without a USDC reserve. If the pool price drops too far, it sells just enough of one stock to repay part of your loan." },
  { tag: AUTOPILOT ? "Live" : "Next", title: "AutoPilot", body: "Rotate into the 7-day leader, cut losers, pause for the weekend. Approve each move, or let the agent trade inside limits a no-owner contract enforces." },
  { tag: "Live", title: "Buy and borrow in one tx", body: "Spend USDC on a stock, deposit it and borrow against it, all in one confirm." },
  { tag: "Live", title: "Basket collateral", body: "Buy the whole Big 7, deposit all seven as one Aave position and borrow against it in one confirm." },
  { tag: "Live", title: "Borrow and guard from X", body: "Ask @bankrbot to open, top up, repay or guard your Stock Port loan from a post." },
  { tag: "Live", title: "Loan Safety Score", body: `How far your stocks can fall before liquidation, with and without your Loan Guard. Open to any app or agent at /api/safety.` },
  { tag: process.env.NEXT_PUBLIC_SPEND_AGENT_ADDRESS ? "Live" : "Next", title: "Spend Agent", body: "Pay with your stocks without selling them. Your agent borrows the exact USDC a payment needs, inside onchain rules, with Aave's own borrow limit as a second lock." },
  { tag: "Live", title: "Sell back to USDC anytime", body: "Sell a whole basket or one stock, 25% to Max, straight back to USDC in your wallet. A minimum set from the Chainlink price protects every sale." },
  { tag: "Live", title: "Offramp", body: "Send USDC from your dashboard to another wallet or to your exchange's deposit address on Base, with the address checked before you confirm." },
  { tag: "Live", title: "Sign in with email or any wallet", body: "Connect with your email, Base Account, MetaMask, Coinbase Wallet, Rainbow, Rabby, Phantom or WalletConnect." },
  { tag: "Live", title: "Stock perps", body: "Go long or short on 18 stocks, up to 5x, with USDC on Base. Market and limit orders, take profit and stop loss, trade history and PNL cards you can share." },
  { tag: "Next", title: "Telegram alerts", body: "Set a price for any of our 18 stocks and get a Telegram message when it's reached. Perps traders also get a warning when a position nears liquidation." },
  { tag: "Next", title: "Safety Net", body: "Weekend Stop for every day, not only while the US market is closed. If health falls under a floor you set, it sells just enough of your stock to repay, before Aave can liquidate you. Your rules, no owner, switch it off any time." },
  { tag: "Soon", title: "Open rescue market", body: "Any agent can rescue a guarded loan and earn a small fee for it, so more than our own keeper watches loans around the clock." },
];

const TAG_STYLE: Record<Item["tag"], { background: string; color: string }> = {
  Live: { background: "#B6F569", color: "#0A0B0D" },
  Next: { background: "#0000FF", color: "#fff" },
  Soon: { background: "var(--raised)", color: "#0A0B0D" },
};

export default function NextPage() {
  return (
    <main className="wrap sec-page" style={{ paddingBottom: 96, maxWidth: 820 }}>
      <GateHead page label="Roadmap" help="" title={<>What&apos;s live<br /><em>and what&apos;s next.</em></>} sub="What you can use on Stock Port today, and what ships next." />
      <div style={{ display: "grid", gap: 12, marginTop: 36 }}>
        {ITEMS.map((i) => (
          <div key={i.title} className="card" style={{ padding: 22, display: "flex", gap: 16, alignItems: "flex-start" }}>
            <span style={{ ...TAG_STYLE[i.tag], fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 999, flex: "none", marginTop: 2 }}>{i.tag}</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{i.title}</div>
              <div className="muted" style={{ fontSize: 15, marginTop: 4 }}>
                {i.body}
              </div>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
