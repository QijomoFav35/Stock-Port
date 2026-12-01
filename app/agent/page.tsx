import GateHead from "@/components/GateHead";
import SpendAgentCard from "@/components/SpendAgentCard";

export const metadata = {
  title: "Spend Agent · Stock Port",
  description:
    "Pay with your stocks without selling them. Your agent borrows the exact USDC a payment needs against your tokenized stocks on Aave V4, inside rules you set onchain.",
};

export default function AgentPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="A4"
          label="Spend Agent"
          title={
            <>
              Pay with your stocks, <em>keep your stocks.</em>
            </>
          }
          sub="When your agent needs USDC for a paid API call, a fee or a bill, it borrows exactly that against your stocks and pays. It never sells, it stays inside your rules, and Loan Guard watches the loan around the clock."
        />
        <SpendAgentCard />
      </section>
    </main>
  );
}
