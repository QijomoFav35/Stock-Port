"use client";
/** The last look before the wallet opens: what goes out, what comes in, and the least you get. Gas is the wallet's to show. */
import type { ReactNode } from "react";
import { AssetLines, AssetLogo, AssetSheet } from "@/components/AssetPanel";
import { useTr } from "@/components/LangProvider";

export type ReviewItem = { symbol: string; icon?: ReactNode; amount: string; note?: string };

function Side({ label, items }: { label: string; items: ReviewItem[] }) {
  const tr = useTr();
  return (
    <div className="rv-side">
      <span className="rv-label">{tr(label)}</span>
      {items.map((i) => (
        <div key={i.symbol} className="rv-item">
          {tr(i.icon) ?? <AssetLogo symbol={i.symbol} size={items.length > 1 ? 28 : 36} />}
          <span className="ax-name">
            <b>{tr(i.symbol)}</b>
          </span>
          <span className="ax-name ax-end num">
            <b>{tr(i.amount)}</b>
            {i.note && <small>{tr(i.note)}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function ReviewSheet({ title, payLabel = "You pay", pay, get, rows, cta, busy, onConfirm, onClose, children }: { title: string; payLabel?: string; pay: ReviewItem[]; get?: ReviewItem[]; rows?: [string, string][]; cta: string; busy?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  const tr = useTr();
  return (
    <AssetSheet title={title} onClose={onClose}>
      <div className="rv">
        <Side label={payLabel} items={pay} />
        {get && <Side label="You receive" items={get} />}
        {rows && <AssetLines rows={rows} />}
        {children}
      </div>
      <button type="button" className="btn btn-blue ax-cta" style={{ marginTop: 0, flex: "none" }} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>
        {tr(cta)}
      </button>
    </AssetSheet>
  );
}
