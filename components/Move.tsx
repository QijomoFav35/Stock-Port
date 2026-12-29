/** A price move with its color. Below 0.05% it is neither up nor down. */
export default function Move({ d1 }: { d1?: number }) {
  if (d1 === undefined) return <span className="mv">…</span>;
  const flat = Math.abs(d1) < 0.0005;
  return (
    <span className={`mv${flat ? "" : d1 < 0 ? " down" : " up"}`}>
      {flat ? "" : d1 < 0 ? "-" : "+"}
      {(Math.abs(d1) * 100).toFixed(1)}%
    </span>
  );
}
