/**
 * The two AI keys of the Stock Port terminal, each with its own job so neither slows the other:
 *  - Suggest (the autocomplete tray): Groq, small fast model.
 *  - Chat (the command modal, tool calls): Gemini first; Groq's larger model takes over when Gemini is rate-limited,
 *    down or slow, and the other way round when only Groq answers.
 * Both speak the OpenAI chat-completions format. Keys stay on the server.
 *
 * Env: GROQ_API_KEY, GEMINI_API_KEY. Optional: TERMINAL_SUGGEST_MODEL, TERMINAL_CHAT_MODEL, TERMINAL_FALLBACK_MODEL.
 */

type Provider = { name: "groq" | "gemini"; url: string; key: string; model: string };

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

const groq = (model: string): Provider | undefined =>
  process.env.GROQ_API_KEY ? { name: "groq", url: GROQ_URL, key: process.env.GROQ_API_KEY, model } : undefined;
const gemini = (model: string): Provider | undefined =>
  process.env.GEMINI_API_KEY ? { name: "gemini", url: GEMINI_URL, key: process.env.GEMINI_API_KEY, model } : undefined;

export function suggestProviders(): Provider[] {
  return [groq(process.env.TERMINAL_SUGGEST_MODEL || "llama-3.1-8b-instant")].filter((p): p is Provider => !!p);
}

export function chatProviders(): Provider[] {
  return [
    gemini(process.env.TERMINAL_CHAT_MODEL || "gemini-2.5-flash-lite"),
    groq(process.env.TERMINAL_FALLBACK_MODEL || "llama-3.3-70b-versatile"),
  ].filter((p): p is Provider => !!p);
}

export const llmConfigured = () => chatProviders().length > 0;

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ChatMsg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type Completion = { content: string | null; toolCalls: ToolCall[]; provider: string };

/**
 * One chat-completions call, trying each provider in order. Moves on when a provider is rate-limited (429),
 * failing (5xx), refuses the request, or takes longer than `timeoutMs`.
 */
export async function complete(
  providers: Provider[],
  body: { messages: ChatMsg[]; tools?: unknown[]; tool_choice?: "auto" | "none"; max_tokens?: number; temperature?: number; response_format?: unknown },
  timeoutMs: number,
): Promise<Completion> {
  let last = "no AI key configured";
  for (const p of providers) {
    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
        body: JSON.stringify({ model: p.model, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        // The reason goes to the server log (never the key), so a failing provider is easy to diagnose.
        const why = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
        console.warn(`[terminal] ${p.name} ${p.model} answered ${res.status}: ${why}`);
        last = `${p.name} ${res.status}`;
        continue;
      }
      const j = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
      const m = j.choices?.[0]?.message;
      if (!m) {
        last = `${p.name} empty`;
        continue;
      }
      return { content: m.content ?? null, toolCalls: m.tool_calls ?? [], provider: p.name };
    } catch (e) {
      last = `${p.name} ${(e as Error).name === "TimeoutError" ? "timeout" : "error"}`;
      console.warn(`[terminal] ${p.name} ${p.model} failed: ${(e as Error).name} ${(e as Error).message}`.slice(0, 300));
    }
  }
  throw new Error(last);
}
