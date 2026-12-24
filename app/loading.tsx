import LoaderMark from "@/components/LoaderMark";

/** Shown while a page's data loads: the fin's three pieces popping in, centred, no box. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <LoaderMark />
    </div>
  );
}
