import AgentTabs from "@/components/AgentTabs";
import GateHead from "@/components/GateHead";
import SpendAgentCard from "@/components/SpendAgentCard";
import LiveAgentCard from "@/components/LiveAgentCard";

export const metadata = {
  title: "Spend Agent · Stock Port",
  description:
    "Give your AI agent a USDC budget backed by your tokenized stocks. It pays approved addresses inside limits you set onchain, borrowing instead of selling.",
};

export default function AgentPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="A4"
          label="AI Agents"
          title={
            <>
              Give your AI agent a budget, <em>backed by your stocks.</em>
            </>
          }
          sub="Connect an AI agent and set its rules: who it may pay, how much per payment and per day. When it needs USDC for an API call, a fee or a bill, it borrows exactly that against your stocks and pays. It can't sell or move your stocks, and you can switch it off any time."
        />
        <AgentTabs on="/agent" />
        <SpendAgentCard />
        <LiveAgentCard />
      </section>
    </main>
  );
}
