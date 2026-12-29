import { headers } from "next/headers";
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";
import GateHead from "@/components/GateHead";
import EarnCard, { type EarnRates } from "@/components/EarnCard";
import LendTabs from "@/components/LendTabs";
import { getAaveYield } from "@/lib/aaveYield";
import { getTr } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Earn · Stock Port",
  description: "Lend USDC to tokenized stock borrowers on Base and earn their interest. Withdraw anytime. Self-custody.",
};

export default async function EarnPage() {
  const tr = await getTr();
  const geoBlocked = isTradingBlocked((await headers()).get(GEO_HEADER));
  const y = await getAaveYield().catch(() => undefined);
  const rates: EarnRates | undefined = y ? { base: y.usdcSupplyApy, reward: y.usdcSupplyReward, rewardEnds: y.usdcRewardEnds } : undefined;
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          tabs={<LendTabs on="/earn" />}
          gate="A1"
          label="Lending"
          title={
            <>{tr("Lend USDC")}<br />
              <em>{tr("Earn from stock loans.")}</em>
            </>
          }
          sub="Your USDC earns a variable rate from borrowers who post tokenized stocks on Aave."
        />
        <div className="sec-card">
          <EarnCard rates={rates} geoBlocked={geoBlocked} />
        </div>
      </section>
    </main>
  );
}
