/**
 * The Stock Port emblem.
 * - The arch: the port of entry.
 * - The three candles inside: your stocks, the last one rising.
 * - The ring of 24 dots: the market clock. Stocks now trade 23 hours a day, so 23 dots are lit
 *   and one is open: the gap when the market is closed, the hours Loan Guard watches.
 */
const RING = Array.from({ length: 24 }, (_, i) => {
  const a = ((i * 15 - 90) * Math.PI) / 180;
  return { i, x: 100 + 82 * Math.cos(a), y: 100 + 82 * Math.sin(a) };
});
const RAYS = Array.from({ length: 11 }, (_, k) => {
  const a = ((-90 + (k - 5) * 15) * Math.PI) / 180;
  return { k, x1: 100 + 40 * Math.cos(a), y1: 118 + 40 * Math.sin(a), x2: 100 + 66 * Math.cos(a), y2: 118 + 66 * Math.sin(a) };
}).filter((r) => r.y2 < 118);

export default function Emblem({ size = 120, fg = "#FFFFFF", bg = "#0000FF", accent = "#FEA8CD", title }: { size?: number; fg?: string; bg?: string; accent?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <circle cx="100" cy="100" r="96" fill={bg} />
      <circle cx="100" cy="100" r="92" fill="none" stroke={fg} strokeWidth="2.5" />
      <circle cx="100" cy="100" r="72" fill="none" stroke={fg} strokeWidth="1.5" />
      {RING.map((d) =>
        d.i === 12 ? (
          <circle key={d.i} cx={d.x} cy={d.y} r="4.2" fill="none" stroke={accent} strokeWidth="2" />
        ) : (
          <circle key={d.i} cx={d.x} cy={d.y} r="2.6" fill={fg} />
        ),
      )}
      {RAYS.map((r) => (
        <line key={r.k} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={fg} strokeWidth="1" opacity=".55" />
      ))}
      <path d="M66 140V104a34 34 0 0 1 68 0v36" fill="none" stroke={fg} strokeWidth="7" strokeLinecap="round" />
      <line x1="52" y1="146" x2="148" y2="146" stroke={fg} strokeWidth="3" strokeLinecap="round" />
      {(
        [
          [82, 118],
          [96, 106],
          [110, 94],
        ] as const
      ).map(([x, top]) => (
        <g key={x}>
          <line x1={x + 4} y1={top - 6} x2={x + 4} y2={136} stroke={fg} strokeWidth="1.6" />
          <rect x={x} y={top} width="8" height={132 - top} rx="1.5" fill={x === 110 ? accent : fg} />
        </g>
      ))}
    </svg>
  );
}
