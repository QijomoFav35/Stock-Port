/** Shown while a page's data loads. The top progress bar (NavProgress) is the only visual cue. */
export default function Loading() {
  return <div role="status" aria-label="Loading" style={{ minHeight: "60vh" }} />;
}
