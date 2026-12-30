/**
 * The Stock Port fin split by its two stripes into three pieces that come in one after the other and stay. Stills for
 * reduced motion (see .ldr in globals.css). `id` keeps two marks on one page apart.
 * `last` false holds the third piece back.
 */
const FIN = "M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z";
// The three pieces: left of the first stripe, between the stripes, right of the second.
const PIECES = ["M0 200 L40 200 L130 0 L0 0 Z", "M40 200 L70 200 L160 0 L130 0 Z", "M70 200 L200 200 L200 0 L160 0 Z"];

export default function FinMark({ id, size, label, color = "var(--logo)", delay, last = true }: { id: string; size: number; label?: string; color?: string; delay?: (piece: number) => string | undefined; last?: boolean }) {
  return (
    <svg className="ldr" width={size} height={size} viewBox="20 20 166 166" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <defs>
        <mask id={`${id}-cut`} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
          <rect width="200" height="200" fill="#fff" />
          <path d="M40 200 L130 0" stroke="#000" strokeWidth="7" />
          <path d="M70 200 L160 0" stroke="#000" strokeWidth="7" />
        </mask>
        {PIECES.map((d, i) => (
          <clipPath key={i} id={`${id}-p${i}`}>
            <path d={d} />
          </clipPath>
        ))}
      </defs>
      <g mask={`url(#${id}-cut)`}>
        {PIECES.map((_, i) => (
          <path key={i} className={i === 2 && !last ? "ldr-off" : `ldr-p ldr-p${i}`} d={FIN} style={{ fill: color, animationDelay: delay?.(i) }} clipPath={`url(#${id}-p${i})`} />
        ))}
      </g>
    </svg>
  );
}
