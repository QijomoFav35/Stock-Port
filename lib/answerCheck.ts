/** Decides whether a model's explanation may be shown: only when all of it can be traced to the evidence it was given. */
export type Evidence = { id: string; text: string; label?: string; url?: string };

const ADVICE = /\b(buy the dip|you should|should (buy|sell)|good time to|great time to|guaranteed|will (rise|fall|drop|recover|bounce|rebound)|don't miss)\b/i;
const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ""));

/** Accept the model's wording only when everything in it can be traced to the evidence. */
export function checkAnswer(raw: string, evidence: Evidence[]): { text: string; uses: string[] } | undefined {
  let j: { why?: unknown; uses?: unknown };
  try {
    j = JSON.parse(raw.replace(/^[^{]*/, "").replace(/[^}]*$/, ""));
  } catch {
    return undefined;
  }
  if (typeof j.why !== "string" || !Array.isArray(j.uses)) return undefined;
  const text = j.why.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
  const uses = j.uses.filter((u): u is string => typeof u === "string" && evidence.some((e) => e.id === u && e.id !== "move"));
  if (text.length < 40 || text.length > 300 || !uses.length || ADVICE.test(text) || /https?:|www\.|[<>{}@]/i.test(text)) return undefined;
  const known = new Set(evidence.flatMap((e) => numbers(e.text)));
  return numbers(text).every((n) => known.has(n)) ? { text, uses } : undefined;
}
