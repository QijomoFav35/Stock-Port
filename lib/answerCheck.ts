/**
 * Decides whether a model's market story may be shown. It must give a cause, and everything in it (numbers, names,
 * sources) must come from the evidence it was given.
 */
export type Evidence = { id: string; text: string; label?: string; url?: string };
export type Answer = { headline: string; why: string; uses: string[] };

const ADVICE = /\b(buy the dip|you should|should (buy|sell)|good time to|great time to|guaranteed|will (rise|fall|drop|recover|bounce|rebound)|don't miss)\b/i;
/** Describing the move again is not a cause. */
const FILLER = /\b(stock[- ]specific|company[- ]specific|idiosyncratic|midpoint|(rest of|broader) (the )?(market|stocks) (is|are|was|were) (up|down|flat)|no clear (reason|cause|catalyst)|unclear why)\b/i;
/** Names that are always fine to use. */
const KNOWN = new Set("base usdc us sec wall street fed stock port congress monday tuesday wednesday thursday friday saturday sunday".split(" "));

const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
/** Capitalised words that don't start a sentence. */
const names = (s: string) => [...s.matchAll(/(?<![.!?:"“]\s|^|["“])\b([A-Z][A-Za-z]{2,})/g)].map((m) => m[1].toLowerCase());

export function checkAnswer(raw: string, evidence: Evidence[]): { ok: Answer } | { bad: string } {
  let j: { headline?: unknown; why?: unknown; uses?: unknown };
  try {
    j = JSON.parse(raw.replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
  } catch {
    return { bad: "not JSON" };
  }
  const tidy = (x: unknown) => (typeof x === "string" ? x.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim() : "");
  const headline = tidy(j.headline).replace(/\.$/, "");
  const why = tidy(j.why);
  if (!headline || !why) return { bad: "the model found no cause" };
  if (headline.length > 100 || why.length < 60 || why.length > 460) return { bad: `length ${headline.length}/${why.length}` };
  const uses = (Array.isArray(j.uses) ? j.uses : []).filter((u): u is string => typeof u === "string" && evidence.some((e) => e.id === u));
  if (!uses.some((u) => /^(news|sec|fed)/.test(u))) return { bad: "no news or filing behind it" };
  const all = `${headline}. ${why}`;
  if (ADVICE.test(all)) return { bad: "advice or a prediction" };
  if (FILLER.test(all)) return { bad: "describes the move instead of explaining it" };
  if (/https?:|www\.|[<>{}@]/i.test(all)) return { bad: "a link or markup" };
  const corpus = evidence.map((e) => `${e.text} ${e.label ?? ""}`).join(" ");
  const known = new Set(numbers(corpus));
  const n = numbers(all).find((x) => !known.has(x));
  if (n) return { bad: `the number ${n} is not in the evidence` };
  const low = corpus.toLowerCase();
  const w = names(why).find((x) => !KNOWN.has(x) && !low.includes(x.replace(/s$/, "")));
  if (w) return { bad: `the name "${w}" is not in the evidence` };
  return { ok: { headline, why, uses } };
}
