/** Runs the desk check (lib/sense.ts) on a text a model wrote. Its daily allowance is its own (SENSE_LLM_MAX, 40). */
import { spend } from "@/lib/dailyCap";
import type { Close } from "@/lib/priceHistory";
import { calendarText } from "@/lib/reportDates";
import { EDITOR, readEditor, soundsOff } from "@/lib/sense";
import { nextOpen, SESSION_LABEL, sessionAt } from "@/lib/marketSession";
import { complete, insightProviders } from "@/lib/terminalLLM";

const MAX = Number(process.env.SENSE_LLM_MAX ?? 40);
const on = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" });
const pct = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(1)}%`;

/** What came before and what comes next, for one stock or, without closes, for the market. */
export function context(closes: Close[] = [], flow?: string, now = Date.now()): string {
  const last = closes.slice(-6);
  const month = closes.length > 21 ? closes[closes.length - 1][1] / closes[closes.length - 22][1] - 1 : undefined;
  return [
    `Now: ${on(now)}, ${SESSION_LABEL[sessionAt(now)].toLowerCase()}. The next US session opens ${on(nextOpen(now))}.`,
    last.length > 1 ? `Before: last sessions ${last.slice(1).map(([t, p], i) => `${on(t * 1000)} ${pct(p / last[i][1] - 1)}`).join(", ")}.${month === undefined ? "" : ` About a month: ${pct(month)}.`}` : "",
    flow ? `Onchain: ${flow}` : "",
    `Ahead: ${calendarText(now)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** What is wrong with the text, or undefined when it passes. When the check can't run, the text doesn't pass. */
export async function deskCheck(card: { headline: string; line: string; dir?: number }, ctx: string, writer: string): Promise<string | undefined> {
  const off = soundsOff(card.headline, card.line, card.dir);
  if (off) return `it ${off}`;
  if (!(await spend("sense", MAX))) return "the desk check has used up its day";
  const all = insightProviders();
  try {
    const r = await complete(
      [...all.filter((p) => p.name !== writer), ...all.filter((p) => p.name === writer)],
      { messages: [{ role: "system", content: EDITOR }, { role: "user", content: `${ctx}\n\nCard${card.dir ? `, on a move ${card.dir > 0 ? "up" : "down"}` : ""}:\n${card.headline}\n${card.line}` }], max_tokens: 2000, temperature: 0, response_format: { type: "json_object" } },
      40_000,
    );
    return readEditor(r.content ?? "");
  } catch {
    return "the desk check couldn't run";
  }
}
