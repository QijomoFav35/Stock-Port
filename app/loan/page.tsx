import GateHead from "@/components/GateHead";
import MyLoan from "@/components/MyLoan";

export const metadata = {
  title: "My loan · Stock Port",
  description: "Your Aave V4 stock loan on Base in one place: what you owe, health, worst case, collateral and Loan Guard.",
};

export default function LoanPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="A3"
          label="My loan"
          title={
            <>
              Your loan, <em>at a glance.</em>
            </>
          }
          sub="What you owe, how safe it is, what would get liquidated and whether Loan Guard is watching. Read straight from Aave on Base."
        />
        <MyLoan />
      </section>
    </main>
  );
}
