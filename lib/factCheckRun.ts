/** Runs lib/factCheck.ts with the AI keys. Its daily allowance is its own (FACTCHECK_LLM_MAX, 90). */
import type { Evidence } from "@/lib/answerCheck";
import { spend } from "@/lib/dailyCap";
import { CHECKER, question, settle, type Checked, type Claim } from "@/lib/factCheck";
import { complete, insightProviders } from "@/lib/terminalLLM";

const MAX = Number(process.env.FACTCHECK_LLM_MAX ?? 90);

/** Undefined when the check couldn't run: then nothing may be shown. `writer`: who wrote the lines, so another one checks them first. */
export async function factCheck(claims: Claim[], evidence: Evidence[], today: string, writer: string): Promise<Checked | undefined> {
  if (!claims.length || !(await spend("factcheck", MAX))) return undefined;
  const all = insightProviders();
  const order = [...all.filter((p) => p.name !== writer), ...all.filter((p) => p.name === writer)];
  try {
    const r = await complete(
      order,
      { messages: [{ role: "system", content: CHECKER }, { role: "user", content: question(claims, evidence, today) }], max_tokens: 4000, temperature: 0, response_format: { type: "json_object" } },
      45_000,
    );
    return r.content ? settle(r.content, claims, evidence) : undefined;
  } catch {
    return undefined;
  }
}
/** Something newer says otherwise. Missing proof alone doesn't mean that. */
export const overturned = (c: Checked | undefined, id: string) => ["contradicted", "outdated"].includes(c?.get(id)?.verdict ?? "");
