import LoaderMark from "@/components/LoaderMark";
import { getTr } from "@/lib/i18nServer";

/** Shown while a page's data loads: the fin's three pieces popping in, centred, no box. */
export default async function Loading() {
  const tr = await getTr();
  return (
    <div role="status" aria-label={tr("Loading")} style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <LoaderMark />
    </div>
  );
}
