/**
 * The one success state for every transaction on Stock Port: a green circle that scales in and a tick that draws
 * itself, then "Successful" and one line saying what happened. No transaction links: when it's done, it's done.
 * Respects "reduce motion".
 */
export function SuccessCheck({ size = 26 }: { size?: number }) {
  return (
    <svg className="ok-check" width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
      <circle className="ok-check-c" cx="26" cy="26" r="24" />
      <path className="ok-check-t" d="M15 27l7 7 15-16" />
    </svg>
  );
}

export default function Success({ line, center = false }: { line?: string; center?: boolean }) {
  return (
    <div className={`ok-box${center ? " ok-center" : ""}`} role="status">
      <div className="ok-head">
        <SuccessCheck />
        <span>Successful</span>
      </div>
      {line && <div className="ok-line">{line}</div>}
    </div>
  );
}
