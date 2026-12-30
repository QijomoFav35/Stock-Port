/**
 * POST /api/terminal/suggest { q, path } -> { suggestions: string[] }
 * Autocomplete for the Stock Port terminal tray. Local suggestions (page, US market clock, what the wallet holds)
 * answer at once; Groq's small model adds completions of what is typed when it answers within 1.2 s.
 * An empty q gives the lines for the empty box (lib/liveIdeas.ts).
 * Rate limit: 60 per minute per IP (lib/rateLimit.ts).
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { localSuggestions, suggestContext } from "@/lib/terminalSuggest";
import { complete, suggestProviders } from "@/lib/terminalLLM";
import { SESSION_COOKIE, SUGGEST_AI, sessionWallet, takeAi } from "@/lib/terminalAuth";
import { NAMES } from "@/lib/terminalTools";
import { readJson } from "@/lib/readJson";
import { clientIp } from "@/lib/geo";
import { boxLines } from "@/lib/liveIdeas";
import { spend } from "@/lib/dailyCap";

export const dynamic = "force-dynamic";

const Body = z.object({
  q: z.string().max(120).default(""),
  path: z.string().max(80).default("/"),
});

const clean = (s: unknown) =>
  typeof s === "string" ? s.replace(/[\r\n\t]+/g, " ").replace(/["<>]/g, "").trim().slice(0, 64) : "";

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ suggestions: [] }, { status: 400 });
  const { q, path } = parsed.data;
  // The empty box: lines from what is going on, straight from memory.
  if (!q.trim()) return NextResponse.json({ suggestions: [], ...boxLines() });
  // Wallet context and AI completions only for signed-in users; visitors get the built-in list.
  const wallet = sessionWallet(req.cookies.get(SESSION_COOKIE)?.value);
  const ctx = await suggestContext(path, wallet);
  const local = localSuggestions(q, ctx, 6);
  const typed = q.trim();
  const allowed = async () =>
    takeAi(`ip:${clientIp(req.headers) ?? "unknown"}:suggest`, SUGGEST_AI.ip) && takeAi(`${wallet}:suggest`, SUGGEST_AI.wallet) && (await spend("suggest", SUGGEST_AI.total));
  if (!wallet || typed.length < 3 || !suggestProviders().length || !(await allowed())) {
    return NextResponse.json({ suggestions: local, source: "local" });
  }

  try {
    const r = await complete(
      suggestProviders(),
      {
        messages: [
          {
            role: "system",
            content:
              "You autocomplete requests for Stock Port, an app to buy, sell and borrow against tokenized US stocks on Base. " +
              NAMES + " " +
              'Return JSON {"s":[...]} with up to 4 short requests (max 8 words each) that complete or rephrase what the user is typing. ' +
              "Requests only (buy, sell, swap, borrow, Loan Guard, portfolio, prices, explain). No advice, no predictions, no answers.",
          },
          { role: "user", content: `Page: ${ctx.path}. US market ${ctx.closed ? "closed" : "open"}. Typing: ${typed}` },
        ],
        temperature: 0.2,
        max_tokens: 120,
        response_format: { type: "json_object" },
      },
      1200,
    );
    const ai = (JSON.parse(r.content ?? "{}") as { s?: unknown[] }).s ?? [];
    const merged = [...new Set([...local.slice(0, 3), ...ai.map(clean).filter(Boolean), ...local.slice(3)])].slice(0, 6);
    return NextResponse.json({ suggestions: merged, source: r.provider });
  } catch {
    return NextResponse.json({ suggestions: local, source: "local" });
  }
}
