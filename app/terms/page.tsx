import Link from "next/link";

export const metadata = {
  title: "Terms · Stock Port",
  description: "The terms for using Stock Port: who can use it, self-custody, risks and no warranty.",
};

const UPDATED = "December 10, 2026";

export default function TermsPage() {
  return (
    <main className="wrap prose" style={{ paddingTop: 56, paddingBottom: 64, maxWidth: 760 }}>
      <div className="eyebrow">Terms</div>
      <h1 className="disp" style={{ fontSize: "clamp(34px,5vw,52px)", lineHeight: 1.05, margin: "12px 0 0" }}>
        Terms of use
      </h1>
      <p className="muted">Last updated {UPDATED}.</p>

      <h2>Who can use it</h2>
      <p>
        You must be 18 or older. Stock Port is not available to persons in the United States, the United Kingdom or other restricted
        regions, and you confirm you are not one before you trade, borrow or set up an agent. Don&apos;t use a VPN or other tool to get
        around this.
      </p>

      <h2>Self-custody</h2>
      <p>
        Stock Port is an interface. You connect your own wallet and sign every tx yourself. We never hold your funds or keys and can&apos;t
        reverse, cancel or refund a tx once it is onchain.
      </p>

      <h2>Contracts and other protocols</h2>
      <p>
        Our contracts on Base are verified, have no owner and can&apos;t be upgraded or paused by us. They rely on protocols we don&apos;t run,
        listed in the <Link href="/docs#contracts">docs</Link>. Any of them can fail, pause or change. Tokenized stocks track a reference price
        and give no shareholder or voting rights.
      </p>

      <h2>Risks</h2>
      <p>
        Prices move, including while the US market is closed. Borrowing and Loop can be liquidated, and a Weekend Stop you set can sell part of
        your collateral. Read the <Link href="/risks">risks</Link> before you use real money. The contracts have had internal reviews, not a
        third-party audit.
      </p>

      <h2>Not investment advice</h2>
      <p>Nothing on this site is investment, legal or tax advice. Baskets and market reads are not recommendations. Past results don&apos;t predict future ones.</p>

      <h2>No warranty</h2>
      <p>
        Stock Port is provided as is, without warranty of any kind. To the extent the law allows, we are not liable for losses from using it,
        including losses from bugs, price moves, liquidations, network outages or other protocols.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. The date at the top shows the latest version.</p>

      <h2>Contact</h2>
      <p>
        For legal, privacy or abuse requests, email <a href="mailto:support@stockport.pro">support@stockport.pro</a>.
      </p>
    </main>
  );
}
