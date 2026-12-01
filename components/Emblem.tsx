/**
 * The Stock Port mark, "The Dock": three shipping containers stacked like a rising chart on a dock.
 * Each container is a stock you brought into port. The pink one on top is the one you borrow against.
 */
export default function Emblem({
  size = 120,
  fg = "#FFFFFF",
  accent = "#FEA8CD",
  cut = "#0000FF",
  title,
}: {
  size?: number;
  fg?: string;
  accent?: string;
  /** Color of the container ribs (usually the background). */
  cut?: string;
  title?: string;
}) {
  const boxes = [
    { x: 8, y: 40, fill: fg, o: 1 },
    { x: 22, y: 26, fill: fg, o: 0.85 },
    { x: 36, y: 12, fill: accent, o: 1 },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {boxes.map((b) => (
        <g key={b.x}>
          <rect x={b.x} y={b.y} width="22" height="14" rx="2.5" fill={b.fill} opacity={b.o} />
          {[5, 9.5, 14, 18.5].map((dx) => (
            <line key={dx} x1={b.x + dx} y1={b.y + 3.5} x2={b.x + dx} y2={b.y + 10.5} stroke={cut} strokeWidth="1.6" strokeLinecap="round" />
          ))}
        </g>
      ))}
      <rect x="4" y="57" width="56" height="3" rx="1.5" fill={fg} />
    </svg>
  );
}
