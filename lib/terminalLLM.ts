/**
 * The two AI keys of the Stock Port terminal, each with its own job so neither slows the other:
 *  - Suggest (the autocomplete tray): Groq, small fast model.
 *  - Chat (the command modal, tool calls): Gemini first; Groq's larger model takes over when Gemini is rate-limited,
 *    down or slow, and the other way round when only Groq answers.
 * Both speak the OpenAI chat-completions format. Keys stay on the server.
 *
 * Env: GROQ_API_KEY, GEMINI_API_KEY. Optional overrides (tried first): TERMINAL_SUGGEST_MODEL, TERMINAL_CHAT_MODEL, TERMINAL_FALLBACK_MODEL.
 */

type Provider = { name: "groq" | "gemini"; url: string; key: string; prefs: string[] };

const GROQ_BASE = "https://api.groq.com/openai/v1";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";

/**
 * Model ids are not hard-coded: providers retire them (gemini-2.5-flash-lite was retired Oct 20, 2026). Each
 * provider gets a preference list; the first one its /models endpoint lists is used, refreshed every hour and
 * again whenever a model answers 404. An env override goes first in the list.
 */
const PREFS = {
  suggest: ["llama-3.1-8b-instant", "meta-llama/llama-4-scout-17b-16e-instruct", "openai/gpt-oss-20b", "qwen/qwen3-32b"],
  groqChat: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "meta-llama/llama-4-maverick-17b-128e-instruct", "meta-llama/llama-4-scout-17b-16e-instruct", "qwen/qwen3-32b"],
  /** Market insights: few calls, better reasoning. */
  geminiInsight: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  groqInsight: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
  geminiChat: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-4-hydrogen", "gemini-3.6-flash"],
};

const groq = (prefs: string[], override?: string): Provider | undefined =>
  process.env.GROQ_API_KEY ? { name: "groq", url: GROQ_BASE, key: process.env.GROQ_API_KEY, prefs: override ? [override, ...prefs] : prefs } : undefined;
const gemini = (prefs: string[], override?: string): Provider | undefined =>
  process.env.GEMINI_API_KEY ? { name: "gemini", url: GEMINI_BASE, key: process.env.GEMINI_API_KEY, prefs: override ? [override, ...prefs] : prefs } : undefined;

export function suggestProviders(): Provider[] {
  return [groq(PREFS.suggest, process.env.TERMINAL_SUGGEST_MODEL)].filter((p): p is Provider => !!p);
}

export function chatProviders(): Provider[] {
  return [gemini(PREFS.geminiChat, process.env.TERMINAL_CHAT_MODEL), groq(PREFS.groqChat, process.env.TERMINAL_FALLBACK_MODEL)].filter(
    (p): p is Provider => !!p,
  );
}

/** For Market insights (lib/insights.ts). The small Gemini model steps in when the larger one is out of free calls. */
export function insightProviders(): Provider[] {
  return [gemini(PREFS.geminiInsight, process.env.INSIGHTS_MODEL), groq(PREFS.groqInsight), gemini(PREFS.geminiChat)].filter((p): p is Provider => !!p);
}

const g = globalThis as unknown as { __spModels?: Map<string, { at: number; ids: string[] }> };
const modelCache = (g.__spModels ??= new Map());

/** The models this key can use, from the provider's own /models list (cached an hour). */
async function available(p: Provider, fresh = false): Promise<string[]> {
  const hit = modelCache.get(p.url);
  if (hit && !fresh && Date.now() - hit.at < 3_600_000) return hit.ids;
  try {
    const res = await fetch(`${p.url}/models`, { headers: { authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(String(res.status));
    const j = (await res.json()) as { data?: { id: string }[] };
    const ids = (j.data ?? []).map((m) => m.id.replace(/^models\//, ""));
    modelCache.set(p.url, { at: Date.now(), ids });
    return ids;
  } catch (e) {
    console.warn(`[terminal] ${p.name} model list failed: ${(e as Error).message}`);
    return hit?.ids ?? [];
  }
}

async function pickModel(p: Provider, fresh = false): Promise<string> {
  const ids = await available(p, fresh);
  if (!ids.length) return p.prefs[0];
  return p.prefs.find((m) => ids.includes(m)) ?? ids.find((m) => /flash-lite|instant|llama|gpt-oss/i.test(m)) ?? ids[0];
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
  const tried: string[] = [];
  for (const p of providers) {
    let model = await pickModel(p);
    try {
      const send = () =>
        fetch(`${p.url}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model, ...body }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      let res = await send();
      if (res.status === 404) {
        // The model was retired: re-read the provider's list and try once more with what it offers now.
        const next = await pickModel(p, true);
        if (next !== model) {
          console.warn(`[terminal] ${p.name} ${model} is gone, switching to ${next}`);
          model = next;
          res = await send();
        }
      }
      if (!res.ok) {
        // The reason goes to the server log (never the key), so a failing provider is easy to diagnose.
        const why = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
        console.warn(`[terminal] ${p.name} ${model} answered ${res.status}: ${why}`);
        tried.push(`${p.name} ${res.status}`);
        continue;
      }
      const j = (await res.json()) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
      const m = j.choices?.[0]?.message;
      if (!m) {
        tried.push(`${p.name} empty`);
        continue;
      }
      return { content: m.content ?? null, toolCalls: m.tool_calls ?? [], provider: p.name };
    } catch (e) {
      tried.push(`${p.name} ${(e as Error).name === "TimeoutError" ? "timeout" : "error"}`);
      console.warn(`[terminal] ${p.name} ${model} failed: ${(e as Error).name} ${(e as Error).message}`.slice(0, 300));
    }
  }
  throw new Error(tried.join(", ") || "no AI key configured");
}
