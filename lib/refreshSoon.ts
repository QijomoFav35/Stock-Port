/**
 * Re-read balances after a confirmed tx: now, and again a few seconds later. The receipt can come from an RPC
 * node that is a block or two ahead of the one serving the next read, so one immediate read can still show the
 * old balance.
 */
export function refreshSoon(fn: () => void) {
  fn();
  setTimeout(fn, 2500);
  setTimeout(fn, 7000);
}
