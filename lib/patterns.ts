/**
 * What a stock did in past sessions like the next one, tested on its onchain closing prices (lib/priceHistory.ts).
 * It counts, it doesn't predict: every result carries its sample size and how the stock does on an ordinary day.
 * The stock is picked by today's move, never by which pattern looks best, because the best of twelve is mostly luck.
 */
import type { Close } from "./priceHistory.ts";
import { nyWeekday } from "./marketSession.ts";

export type Pattern = {
  kind: "weekday" | "afterDrop" | "afterRise";
  n: number;
  up: number;
  /** Share of all sessions that closed higher, for comparison. */
  baseUp: number;
  median: number;
  /** The middle half of past outcomes. */
  lo: number;
  hi: number;
};

export const MIN_SAMPLE = 8;
export const BIG_MOVE = 0.03;
const DAY = 86_400;

const quantile = (sorted: number[], q: number) => {
  const i = (sorted.length - 1) * q;
  const f = Math.floor(i);
  return sorted[f] + (sorted[Math.min(f + 1, sorted.length - 1)] - sorted[f]) * (i - f);
};

/**
 * @param closes daily closes, oldest first
 * @param sessionMs a moment inside the session being looked at
 */
export function findPattern(closes: Close[], sessionMs: number): Pattern | undefined {
  // One move per pair of neighbouring sessions. A hole of more than 5 days is not a daily move.
  const moves = closes.slice(1).flatMap(([t, p], i) => (t - closes[i][0] <= 5 * DAY && closes[i][1] > 0 ? [{ t, r: p / closes[i][1] - 1 }] : []));
  if (moves.length < 2 * MIN_SAMPLE) return undefined;
  const last = moves[moves.length - 1].r;
  const build = (kind: Pattern["kind"], xs: number[]): Pattern | undefined => {
    if (xs.length < MIN_SAMPLE) return undefined;
    const s = [...xs].sort((a, b) => a - b);
    return { kind, n: s.length, up: s.filter((x) => x > 0).length, baseUp: moves.filter((m) => m.r > 0).length / moves.length, median: quantile(s, 0.5), lo: quantile(s, 0.25), hi: quantile(s, 0.75) };
  };
  if (Math.abs(last) >= BIG_MOVE) {
    const after = moves.slice(1).filter((_, i) => (last < 0 ? moves[i].r <= -BIG_MOVE : moves[i].r >= BIG_MOVE));
    const p = build(last < 0 ? "afterDrop" : "afterRise", after.map((m) => m.r));
    if (p) return p;
  }
  const wd = nyWeekday(sessionMs);
  return build("weekday", moves.filter((m) => nyWeekday(m.t * 1000) === wd).map((m) => m.r));
}
