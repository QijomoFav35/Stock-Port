/** What the insight engine did lately, for the terminal and the status page (app/api/market-read/status). No secrets. */
const g = globalThis as unknown as { __insightLog?: string[] };
const lines = (g.__insightLog ??= []);

export function note(text: string) {
  const line = text.replace(/\s+/g, " ").slice(0, 400);
  console.log(`[insights] ${line}`);
  lines.push(`${new Date().toISOString().slice(11, 19)}  ${line}`);
  if (lines.length > 60) lines.shift();
}
export const notes = () => [...lines];
