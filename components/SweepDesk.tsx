"use client";
/** Sweep on its own page: choose the basket, then the leftovers that go into it. */
import { useState } from "react";
import { AssetButton, AssetStack } from "@/components/AssetPanel";
import BasketSheet from "@/components/BasketSheet";
import SweepCard from "@/components/SweepCard";
import { getBasket } from "@/lib/baskets";
import { useTr } from "@/components/LangProvider";

export default function SweepDesk({ geoBlocked, initialId }: { geoBlocked: boolean; initialId: string }) {
  const tr = useTr();
  const [id, setId] = useState(initialId);
  const [sheet, setSheet] = useState(false);
  const basket = getBasket(id);
  return (
    <div className="sec-narrow" id="trade">
      <div className="ax-into">
        <span>{tr("Sweep into")}</span>
        <AssetButton symbol={basket.name} sub={`${basket.legs.length} stocks`} icon={<AssetStack symbols={basket.legs.map((l) => l.symbol)} />} onClick={() => setSheet(true)} />
      </div>
      {sheet && <BasketSheet title="Sweep into" on={id} onPick={setId} onClose={() => setSheet(false)} />}
      <SweepCard key={id} geoBlocked={geoBlocked} basket={{ id, name: basket.name }} />
    </div>
  );
}
