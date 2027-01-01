/**
 * POST /api/terminal { messages: [{ role, content }], wallet?, path? } -> { blocks, source }
 * The Stock Port terminal's brain.
 *  1. Fast path ($0): common requests ("buy $20 of Big 7", "sell half my NVDA", "my portfolio", "markets") are parsed
 *     here and answered from live data, with no AI call.
 *  2. Otherwise a two-step AI loop (lib/terminalLLM.ts: Gemini, Groq as failover): the model may call the tools in
 *     lib/terminalTools.ts, then writes a short answer from what they returned.
 * The model never writes calldata, addresses or slippage. Its trades must match the words the person typed (doubt in
 * lib/orderText.ts), or they become a question. A trade comes back as an intent that the browser carries
 * out with the app's own hooks, checked by lib/txGuard.ts, and the user reviews and signs it in their wallet.
 * Only for signed-in wallets, no balance needed (lib/terminalAuth.ts); the wallet comes from the session
 * cookie, never from the request body. Rate limit: 25 per minute per IP (lib/rateLimit.ts), plus a daily number of
 * AI answers per wallet. General questions are answered once and shared from a 30-minute cache.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { TOOL_SCHEMAS, parseIntent, runTool, type TerminalBlock } from "@/lib/terminalTools";
import { usesDecimalComma } from "@/lib/amount";
import { htmlLang } from "@/lib/i18n";
import { getLang } from "@/lib/i18nServer";
import { asksMore } from "@/lib/orderText";
import { chatProviders, complete, llmConfigured, type ChatMsg } from "@/lib/terminalLLM";
import { SESSION_LABEL, marketNow } from "@/lib/marketSession";
import { spend } from "@/lib/dailyCap";
import { followUps, walletSummary } from "@/lib/terminalSuggest";
import { DAILY_AI, IP_AI, TOTAL_AI, SESSION_COOKIE, cached, questionKey, remember, sessionWallet, takeAi } from "@/lib/terminalAuth";
import { NAMES } from "@/lib/terminalTools";
import { readJson } from "@/lib/readJson";
import { clientIp } from "@/lib/geo";

export const dynamic = "force-dynamic";

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(600) }))
    .min(1)
    .max(12),
  path: z.string().max(80).optional(),
});

const SYSTEM = (m: ReturnType<typeof marketNow>, hasWallet: boolean) =>
  [
    "You are the assistant inside Stock Port, a self-custody app on Base to buy baskets of tokenized US stocks, sell them for USDC, swap ETH and USDC, borrow USDC against stocks on Aave without selling, and protect loans with Loan Guard.",
    NAMES,
    `US stock market right now: ${SESSION_LABEL[m.session]}. Regular hours are 9:30 to 16:00 New York time. ${m.navFrozen ? "Reference prices are frozen until it reopens. " : ""}The tokens trade on Base at any hour. ${hasWallet ? "The user's wallet is connected." : "No wallet is connected."}`,
    "Rules:",
    "- Answer in 1 to 3 short plain sentences. No markdown, no lists, no emojis.",
    "- Never give financial advice: don't say what to buy or sell, don't predict prices. Explain and do what the user asks.",
    "- Never state a price, balance or rate you did not get from a tool in this conversation. Use get_markets or get_portfolio.",
    "- Use buy_basket, sell or swap_eth_usdc only when the user clearly asks to trade, with the amount they gave. If something is missing, ask.",
    "- You can't wait for a price or a time, and you can't place limit orders. If asked, say so and don't prepare a trade.",
    "- A trade you prepare is NOT done: the user reviews it and signs in their wallet. Never say it was bought or sold.",
    "- If a question isn't about Stock Port, stocks, or the user's money on Stock Port, say you can only help with Stock Port.",
  ].join("\n");

/** Every answer carries up to three next steps (lib/terminalSuggest.ts followUps). */
async function reply(blocks: TerminalBlock[], source: string, question: string, wallet?: string) {
  const w = await walletSummary(wallet).catch(() => undefined);
  return NextResponse.json({ blocks, source, followUps: followUps(blocks, question, w) });
}

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const wallet = sessionWallet(req.cookies.get(SESSION_COOKIE)?.value);
  if (!wallet) return NextResponse.json({ error: "sign_in", message: "Connect your wallet and sign in to use the terminal." }, { status: 401 });
  const { messages } = parsed.data;
  const last = messages[messages.length - 1];
  if (last.role !== "user") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  // Same rule as the number fields (components/AmountInput.tsx): the site's and the browser's language say what "1,000" means.
  const comma = usesDecimalComma(htmlLang(await getLang())) || usesDecimalComma(req.headers.get("accept-language")?.split(/[,;]/)[0] || "en");
  const said = { texts: messages.filter((m) => m.role === "user").map((m) => m.content), comma };

  // 1. Fast path: no AI, not counted.
  try {
    const fast = await parseIntent(last.content, wallet, comma);
    if (fast) return reply(fast, "fast", last.content, wallet);
  } catch {
    /* fall through to the AI */
  }

  if (!llmConfigured()) {
    return NextResponse.json({
      blocks: [{ text: "The chat assistant isn't switched on yet. Try: \"Buy $50 of Chip Port\", \"Sell 50% of my Big 7\", \"Show my portfolio\" or \"Markets\"." }],
      source: "off",
    });
  }

  // 2. General question asked before (and not about anyone's wallet)? Answer from the shared cache.
  const key = messages.length === 1 ? questionKey(last.content) : "";
  const hit = key ? cached<TerminalBlock[]>(key) : undefined;
  if (hit) return reply(hit, "cache", last.content, wallet);

  if (!takeAi(wallet)) {
    return NextResponse.json({
      blocks: [{ text: `You've used today's ${DAILY_AI} assistant answers. Quick requests still work: "Buy $50 of Chip Port", "Sell 50% of my Big 7", "Show my portfolio".` }],
      source: "quota",
    });
  }

  if (!takeAi(`ip:${clientIp(req.headers) ?? "unknown"}`, IP_AI) || !(await spend("chat", TOTAL_AI))) {
    return NextResponse.json({
      blocks: [{ text: 'The assistant is very busy today and will be back tomorrow. Quick requests still work: "Buy $50 of Chip Port", "Sell 50% of my Big 7", "Show my portfolio".' }],
      source: "quota",
    });
  }

  // 3. AI with tools, two steps at most.
  const convo: ChatMsg[] = [
    { role: "system", content: SYSTEM(marketNow(), !!wallet) },
    ...messages.slice(-8).map((m) => ({ role: m.role, content: m.content }) as ChatMsg),
  ];
  try {
    // If a provider rejects the tool list, still answer: ask again as plain chat (no tools, so no actions).
    const first = await complete(chatProviders(), { messages: convo, tools: [...TOOL_SCHEMAS], tool_choice: "auto", temperature: 0.2, max_tokens: 300 }, 9000).catch(
      (e: Error) => {
        console.warn(`[terminal] tool call failed everywhere (${e.message}); retrying as plain chat`);
        return complete(chatProviders(), { messages: convo, temperature: 0.2, max_tokens: 300 }, 9000);
      },
    );
    if (!first.toolCalls.length) {
      const blocks = [{ text: tidy(first.content) }];
      if (key) remember(key, blocks); // no tool was used, so nothing in it is about this wallet
      return reply(blocks, first.provider, last.content, wallet);
    }

    const blocks: TerminalBlock[] = [];
    const results: ChatMsg[] = [];
    let actions = 0;
    for (const call of first.toolCalls.slice(0, 3)) {
      const out = await runTool(call.function.name, call.function.arguments, wallet, said);
      for (const b of out) {
        if (b.action && ++actions > 1) continue; // one action card per answer
        blocks.push(b);
        // Never let one card look like the whole request.
        if (b.action && b.action.kind !== "link" && asksMore(last.content)) blocks.push({ text: "This is one step only. Ask for the next one when it's done." });
      }
      results.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out).slice(0, 4000) });
    }
    // A prepared trade speaks for itself; only reads get a written answer.
    if (actions === 0) {
      const second = await complete(
        chatProviders(),
        { messages: [...convo, { role: "assistant", content: first.content ?? null, tool_calls: first.toolCalls.slice(0, 3) }, ...results], temperature: 0.2, max_tokens: 220 },
        9000,
      ).catch(() => undefined);
      if (second?.content) blocks.unshift({ text: tidy(second.content) });
    }
    return reply(blocks, first.provider, last.content, wallet);
  } catch (e) {
    const why = (e as Error).message;
    console.warn(`[terminal] no AI answer: ${why}`);
    return NextResponse.json({
      blocks: [
        {
          text:
            "I couldn't reach the assistant just now. Quick requests still work: \"Buy $50 of Chip Port\", \"Sell 50% of my Big 7\", \"Show my portfolio\"." +
            (process.env.NODE_ENV === "development" ? ` (dev: ${why})` : ""),
        },
      ],
      source: "error",
    });
  }
}

/** Plain text, short, no markdown leftovers. */
function tidy(s: string | null): string {
  return (s ?? "")
    .replace(/[*_`#>]+/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 900) || "I couldn't answer that. Try rephrasing.";
}
