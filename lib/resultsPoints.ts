/**
 * Bull and bear points from a company's own SEC results. Code writes them, not a model: every number, period and
 * comparison comes straight from the filing. Its own file so scripts/check-insights.mjs can test it.
 */
import type { Results } from "./secFilings.ts";

export const RESULTS_ID = "results";
type Pair = [now: number, yearAgo?: number];
type Sides = { bull: { text: string; uses: string[] }[]; bear: { text: string; uses: string[] }[] };

const money = (x: number) => {
  const b = Math.round(x / 1e8) / 10;
  return b >= 1 ? `$${b.toFixed(1)} billion` : `$${Math.round(x / 1e6)} million`;
};
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** Change against a year before, in percent. Undefined when either is missing or not above zero: a percentage would mislead. */
const grew = (v?: Pair) => (v && v[1] !== undefined && v[0] > 0 && v[1] > 0 ? (v[0] / v[1] - 1) * 100 : undefined);
/** "rose 25% from a year before to $127.6 billion". Very large changes are given in dollars, which say more. */
const change = (v: Pair, g: number) =>
  Math.abs(g) > 300 ? `${g > 0 ? "rose" : "fell"} from ${money(v[1]!)} a year before to ${money(v[0])}` : `${g > 0 ? "rose" : "fell"} ${Math.round(Math.abs(g))}% from a year before to ${money(v[0])}`;

/** `bitcoin`: most of the net result is the change in value of the bitcoin the company holds, and the line says so. */
export function resultsPoints(r: Results | undefined, bitcoin = false): Sides {
  const out: Sides = { bull: [], bear: [] };
  if (!r) return out;
  const add = (side: "bull" | "bear", text: string) => out[side].push({ text, uses: [RESULTS_ID] });
  const period = `in the ${r.year ? "year" : "quarter"} that ended ${day(r.end)}`;
  const extra = (what: string) => r.extra?.find((x) => x.what === what)?.v;
  const rev = grew(r.revenue);
  if (rev !== undefined && Math.abs(rev) >= 2) add(rev > 0 ? "bull" : "bear", `Revenue ${change(r.revenue!, rev)} ${period}.`);

  if (r.profit) {
    const [now, then] = r.profit;
    const g = grew(r.profit);
    const why = bitcoin ? " Most of it is the change in value of the bitcoin it holds." : "";
    if (g !== undefined && Math.abs(g) >= 2) add(g > 0 ? "bull" : "bear", `Net income ${change(r.profit, g)} ${period}.${why}`);
    else if (now > 0 && then !== undefined && then < 0) add("bull", `Net income was ${money(now)} ${period}, after a net loss of ${money(-then)} a year before.${why}`);
    else if (now < 0) add("bear", `Net loss was ${money(-now)} ${period}${then === undefined ? "" : then > 0 ? `, after net income of ${money(then)} a year before` : `, against a net loss of ${money(-then)} a year before`}.${why}`);
  }

  const debt = extra("Long-term debt");
  const owes = grew(debt);
  if (owes !== undefined) add(owes > 0 ? "bear" : "bull", `Long-term debt ${change(debt!, owes)}.`);
  // What it spends says little on its own, so it is set against revenue.
  if (rev !== undefined)
    for (const what of ["Cost of revenue", "Operating expenses", "Inventory", "Research and development spending"]) {
      const v = extra(what);
      const g = grew(v);
      if (g === undefined || Math.abs(g - rev) < 5) continue;
      const own = `${what} ${change(v!, g)}`;
      const of = `revenue ${Math.round(rev) === 0 ? "was flat" : `${rev > 0 ? "rose" : "fell"} ${Math.round(Math.abs(rev))}%`}`;
      if (g > rev && g > 0) add("bear", `${own}, while ${of}.`);
      else if (g < rev && rev > 0 && what !== "Research and development spending" && what !== "Inventory") add("bull", `${own}, while ${of}.`);
    }
  return out;
}
