"use client";
/** The list of baskets, opened from a card's asset button. */
import { AssetRow, AssetSheet, AssetStack } from "@/components/AssetPanel";
import { BASKETS } from "@/lib/baskets";

export default function BasketSheet({ title, on, skip, onPick, onClose }: { title: string; on: string; skip?: string; onPick: (id: string) => void; onClose: () => void }) {
  return (
    <AssetSheet title={title} onClose={onClose}>
      <div className="ax-list">
        {BASKETS.filter((b) => b.id !== skip).map((b) => (
          <AssetRow
            key={b.id}
            logo={<AssetStack symbols={b.legs.map((l) => l.symbol)} size={36} />}
            title={b.name}
            sub={`${b.legs.length} stocks`}
            on={b.id === on}
            onClick={() => {
              onPick(b.id);
              onClose();
            }}
          />
        ))}
      </div>
    </AssetSheet>
  );
}
