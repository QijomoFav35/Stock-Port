import DashTabs from "@/components/DashTabs";
import GateHead from "@/components/GateHead";
import SendUsdc from "@/components/SendUsdc";
import { getTr } from "@/lib/i18nServer";

export const metadata = {
  title: "Send · Stock Port",
  description: "Send USDC on Base to a wallet or an exchange deposit address.",
};

export default async function SendPage() {
  const tr = await getTr();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          tabs={<DashTabs on="/dashboard/send" />}
          gate="A3"
          label="Dashboard"
          title={
            tr("Send USDC.")
          }
          sub="To a wallet or an exchange, on Base."
        />
        <div className="sec-card">
          <SendUsdc />
        </div>
      </section>
    </main>
  );
}
