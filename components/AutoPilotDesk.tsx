"use client";
/** AutoPilot on its own page. A move you approve opens in Trade, where it is reviewed and signed. */
import { useRouter } from "next/navigation";
import AutoPilotCard from "@/components/AutoPilotCard";
import type { StockInfo } from "@/components/BasketDesk";
import { BASKETS } from "@/lib/baskets";

export default function AutoPilotDesk({ stocks, geoBlocked }: { stocks: Record<string, StockInfo>; geoBlocked: boolean }) {
  const router = useRouter();
  return (
    <div className="sec-narrow" id="trade">
      <AutoPilotCard
        baskets={BASKETS}
        stocks={stocks}
        geoBlocked={geoBlocked}
        onApprove={(from, to) => router.push(`/baskets?basket=${to}${from ? `&mode=rotate&from=${from}` : ""}#trade`)}
      />
    </div>
  );
}
