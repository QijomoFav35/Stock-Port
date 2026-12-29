
import { getTr } from "@/lib/i18nServer";/**
 * Loading mark: the Stock Port fin split by its two stripes into three pieces that come in one after the other
 * and stay. No box behind it. Stills for reduced motion (see .ldr in globals.css).
 */
const FIN = "M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z";
// The three pieces: left of the first stripe, between the stripes, right of the second.
const PIECES = ["M0 200 L40 200 L130 0 L0 0 Z", "M40 200 L70 200 L160 0 L130 0 Z", "M70 200 L200 200 L200 0 L160 0 Z"];

export default async function LoaderMark({ size = 56 }: { size?: number }) {
  const tr = await getTr();
  return (
    <svg className="ldr" width={size} height={size} viewBox="20 20 166 166" role="img" aria-label={tr("Loading")}>
      <defs>
        <mask id="ldr-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
          <rect width="200" height="200" fill="#fff" />
          <path d="M40 200 L130 0" stroke="#000" strokeWidth="7" />
          <path d="M70 200 L160 0" stroke="#000" strokeWidth="7" />
        </mask>
        {PIECES.map((d, i) => (
          <clipPath key={i} id={`ldr-p${i}`}>
            <path d={d} />
          </clipPath>
        ))}
      </defs>
      <g mask="url(#ldr-cut)">
        {PIECES.map((_, i) => (
          <path key={i} className={`ldr-p ldr-p${i}`} d={FIN} style={{ fill: "var(--logo)" }} clipPath={`url(#ldr-p${i})`} />
        ))}
      </g>
    </svg>
  );
}
