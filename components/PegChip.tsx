import { PEG_LABEL, PEG_STYLE, spreadText, type PegHealth } from "@/lib/peg";

const usd = (n: number) => "$" + n.toFixed(2);

/** "+0.3% vs NAV". Pool price vs the Chainlink reference, from lib/pegHealth.ts. Plain text while it is fine; only a problem gets a badge. */
export default function PegChip({ peg, compact = false }: { peg?: PegHealth; compact?: boolean }) {
  const status = peg?.status ?? "unknown";
  if (status === "unknown") return null;
  const spread = spreadText(peg);
  const title =
    peg?.poolPrice && peg.refPrice ? `Pool ${usd(peg.poolPrice)} vs NAV ${usd(peg.refPrice)}` : "Pool price vs NAV unavailable";
  if (status === "healthy")
    return (
      <span className="num" title={title} style={{ fontSize: compact ? 13 : 14, whiteSpace: "nowrap" }}>
        {spread}
      </span>
    );
  return (
    <span
      title={title}
      style={{
        ...PEG_STYLE[status],
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: compact ? "2px 8px" : "3px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {spread && <span className="num">{spread}</span>}
      {spread && <span aria-hidden="true">·</span>}
      {PEG_LABEL[status]}
    </span>
  );
}
