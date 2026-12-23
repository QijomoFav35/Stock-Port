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

const words = (s: string) => s.toLowerCase().match(/[a-z0-9$%.]*[a-z0-9$%]/g) ?? [];
/** This many words in a row, the same as in an article, is copying it. Facts are free to use, wording isn't. */
const RUN = 9;

const tidy = (x: unknown) => (typeof x === "string" ? x.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim() : "");

/** Tells what is wrong with a sentence, given the evidence it must rest on. Undefined when it holds up. */
export function judge(evidence: Evidence[]): (t: string) => string | undefined {
  const corpus = evidence.map((e) => `${e.text} ${e.label ?? ""}`).join(" ");
  const known = new Set(numbers(corpus));
  const low = corpus.toLowerCase();
  const news = evidence.filter((e) => e.id.startsWith("news"));
  const theirs = new Set(news.flatMap((e) => words(e.text).map((_, i, w) => (i + RUN <= w.length ? w.slice(i, i + RUN).join(" ") : ""))));
  const sites = news.flatMap((e) => e.label?.replace(/^www\./, "").split(".")[0] ?? []).filter((x) => /^[a-z0-9-]{3,}$/i.test(x));
  const credit = sites.length ? new RegExp(`\\b(?:according to|reported by|per|via) (?:${sites.join("|")})\\b|\\b(?:${sites.join("|")}) (?:reports|reported|says|said)\\b`, "i") : undefined;
  return (t) => {
    if (ADVICE.test(t)) return "advice or a prediction";
    if (FILLER.test(t)) return "describes the move instead of explaining it";
    if (/https?:|www\.|[<>{}@]/i.test(t)) return "a link or markup";
    if (credit?.test(t)) return "names the publisher, state the fact itself";
    if (words(t).some((_, i, w) => i + RUN <= w.length && theirs.has(w.slice(i, i + RUN).join(" ")))) return "copies an article's wording, use your own words";
    const n = numbers(t).find((x) => !known.has(x));
    if (n) return `the number ${n} is not in the evidence`;
    const w = names(t).find((x) => !KNOWN.has(x) && !low.includes(x.replace(/s$/, "")));
    return w && `the name "${w}" is not in the evidence`;
  };
}

export function checkAnswer(raw: string, evidence: Evidence[]): { ok: Answer } | { bad: string } {
  let j: { headline?: unknown; why?: unknown; uses?: unknown };
  try {
    j = JSON.parse(raw.replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
  } catch {
    return { bad: "not JSON" };
  }
  const headline = tidy(j.headline).replace(/\.$/, "");
  const why = tidy(j.why);
  if (!headline || !why) return { bad: "the model found no cause" };
  if (headline.length > 110) return { bad: `the headline has ${headline.length} characters, at most 80` };
  const uses = (Array.isArray(j.uses) ? j.uses : []).filter((u): u is string => typeof u === "string" && evidence.some((e) => e.id === u));
  if (!uses.some((u) => /^(news|sec|fed)/.test(u))) return { bad: "no news or filing behind it" };
  const wrong = judge(evidence);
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

export type Point = { text: string; uses: string[] };
export type Cases = { bull: Point[]; bear: Point[]; watch?: Point };
/** The reader weighs the two cases, so no verdicts, ratings or targets, not even an analyst's. */
const VERDICT = /\b(price targets?|target price|(buy|sell|hold|outperform|overweight|underweight) rating|rated? (a )?(buy|sell|hold|outperform)|(over|under)valued|bargain|no[- ]brainer|must[- ](buy|own)|to the moon)\b/i;

/** Both cases of a stock. Weak points are left out, and both sides end up with the same number, 2 or 3. */
export function checkCases(raw: string, evidence: Evidence[]): { ok: Cases } | { bad: string } {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw.replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
  } catch {
    return { bad: "not JSON" };
  }
  const wrong = judge(evidence);
  let why = "";
  const point = (x: unknown): Point[] => {
    const p = (x ?? {}) as { text?: unknown; uses?: unknown };
    const text = tidy(p.text);
    if (!text) return [];
    const uses = (Array.isArray(p.uses) ? p.uses : []).filter((u): u is string => typeof u === "string" && evidence.some((e) => e.id === u));
    const bad =
      text.length < 30 || text.length > 220
        ? "a point must have 60 to 180 characters"
        : VERDICT.test(text)
          ? "a rating, price target or verdict"
          : !uses.some((u) => /^(news|sec|fin)/.test(u))
            ? "a point has no news, filing or results behind it"
            : wrong(text);
    if (bad) return (why ||= bad), [];
    return [{ text, uses }];
  };
  const seen = new Set<string>();
  const side = (x: unknown) => (Array.isArray(x) ? x : []).flatMap(point).filter((p) => !seen.has(p.text) && seen.add(p.text));
  const bull = side(j.bull);
  const bear = side(j.bear);
  const n = Math.min(3, bull.length, bear.length);
  if (n < 2) return { bad: `${why || "too few points"} (${bull.length} bull and ${bear.length} bear points hold up, 2 each are needed)` };
  return { ok: { bull: bull.slice(0, n), bear: bear.slice(0, n), watch: point(j.watch)[0] } };
}
