/**
 * After a tx confirms in the app, send its hash to /api/stats/report. The server checks it onchain (succeeded,
 * carries our Builder Code, touches a Stock Port contract or stock) before counting it, so /stats shows it at once
 * instead of waiting for the background log scan. Fire and forget: it never blocks or fails a user flow.
 */
export function reportTxs(hashes: readonly string[]) {
  const list = [...new Set(hashes)].filter((h) => /^0x[0-9a-fA-F]{64}$/.test(h)).slice(0, 10);
  if (!list.length || typeof fetch === "undefined") return;
  fetch("/api/stats/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hashes: list }),
    keepalive: true,
  }).catch(() => {});
}
