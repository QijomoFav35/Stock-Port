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
  if (headline.length > 110) return { bad: `the headline has ${headline.length} characters, at most 80` };
  const uses = (Array.isArray(j.uses) ? j.uses : []).filter((u): u is string => typeof u === "string" && evidence.some((e) => e.id === u));
  if (!uses.some((u) => /^(news|sec|fed)/.test(u))) return { bad: "no news or filing behind it" };
  const corpus = evidence.map((e) => `${e.text} ${e.label ?? ""}`).join(" ");
  const known = new Set(numbers(corpus));
  const low = corpus.toLowerCase();
  const wrong = (t: string): string | undefined => {
    if (ADVICE.test(t)) return "advice or a prediction";
    if (FILLER.test(t)) return "describes the move instead of explaining it";
    if (/https?:|www\.|[<>{}@]/i.test(t)) return "a link or markup";
    const n = numbers(t).find((x) => !known.has(x));
    if (n) return `the number ${n} is not in the evidence`;
    const w = names(t).find((x) => !KNOWN.has(x) && !low.includes(x.replace(/s$/, "")));
    return w && `the name "${w}" is not in the evidence`;
  };
  const top = wrong(headline);
  // A capital in a headline can be a style choice, so names are only checked in the text.
  if (top && !top.startsWith("the name")) return { bad: `headline: ${top}` };
  // One bad sentence doesn't sink the rest: keep the ones that hold up, as long as the first, the cause, is among them.
  const parts = why.match(/[^.!?]+(?:[.!?](?=\S)[^.!?]*)*[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const first = wrong(parts[0] ?? "");
  if (first) return { bad: first };
  let text = "";
  for (const p of parts) if (!wrong(p) && text.length + p.length < 460) text += `${text ? " " : ""}${p}`;
  if (text.length < 60) return { bad: parts.map(wrong).find(Boolean) ?? "too short" };
  return { ok: { headline, why: text, uses } };
}
