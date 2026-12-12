"use client";
/**
 * The Stock Port terminal: a centered panel over a blurred page. Opens from the home pill, the Ask pill in the
 * top bar, or Cmd/Ctrl+K. Answers come as plain text, hairline rows of numbers (green up, red down) and at most one
 * action card, which the user reviews and signs. Mounted once, in the layout.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { usePathname } from "next/navigation";
import { TERMINAL_OPEN } from "@/lib/terminalBus";
import TerminalAction from "@/components/TerminalActions";
import type { TerminalBlock } from "@/lib/terminalTools";

type Turn = { role: "user"; text: string } | { role: "assistant"; blocks: TerminalBlock[] };

const pct = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)}%`;
const asText = (t: Turn) => (t.role === "user" ? t.text : t.blocks.map((b) => [b.text, b.title, b.action && JSON.stringify(b.action)].filter(Boolean).join(" ")).join(" ").slice(0, 600));

export default function TerminalDrawer() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const { address } = useAccount();
  const path = usePathname();
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;

  const ask = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t || busy) return;
      const next: Turn[] = [...turnsRef.current, { role: "user", text: t }];
      setTurns(next);
      setQ("");
      setBusy(true);
      try {
        const res = await fetch("/api/terminal", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            messages: next.slice(-8).map((x) => ({ role: x.role, content: asText(x) || "…" })),
            wallet: address,
            path,
          }),
        });
        const j = (await res.json().catch(() => ({}))) as { blocks?: TerminalBlock[]; message?: string };
        const blocks = j.blocks?.length ? j.blocks : [{ text: res.status === 429 ? "Too many requests. Wait a moment and try again." : (j.message ?? "Something went wrong. Try again.") }];
        setTurns((cur) => [...cur, { role: "assistant", blocks }]);
      } catch {
        setTurns((cur) => [...cur, { role: "assistant", blocks: [{ text: "Couldn't reach Stock Port. Check your connection and try again." }] }]);
      } finally {
        setBusy(false);
      }
    },
    [address, path, busy],
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      setOpen(true);
      const query = (e as CustomEvent<string | undefined>).detail;
      if (query) void ask(query);
      setTimeout(() => input.current?.focus(), 30);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        setTimeout(() => input.current?.focus(), 30);
      } else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener(TERMINAL_OPEN, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(TERMINAL_OPEN, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, [ask]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, busy]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="term-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="term-panel" role="dialog" aria-modal="true" aria-label="Ask Stock Port">
        <div className="term-log" aria-live="polite">
          {turns.length === 0 && <p className="term-empty">Ask about prices or your portfolio, or type a trade like “Buy $20 of Big 7”.</p>}
          {turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="term-q">
                {t.text}
              </div>
            ) : (
              <div key={i} className="term-a">
                {t.blocks.map((b, j) => (
                  <div key={j} className="term-block">
                    {b.text && <p className="term-text">{b.text}</p>}
                    {b.rows && (
                      <div className="term-rows">
                        {b.title && <div className="term-rows-h">{b.title}</div>}
                        {b.rows.map((r, k) => (
                          <div key={k} className="term-row">
                            <span>
                              {r.label}
                              {r.sub && <span className="term-sub"> · {r.sub}</span>}
                            </span>
                            <span className="num">
                              {r.value}
                              {r.delta !== undefined && <span className={`term-d ${r.delta >= 0 ? "up" : "down"}`}>{pct(r.delta)}</span>}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {b.action && <TerminalAction a={b.action} onNavigate={() => setOpen(false)} />}
                  </div>
                ))}
              </div>
            ),
          )}
          {busy && <div className="term-thinking">Thinking…</div>}
          <div ref={end} />
        </div>
        <form
          className="term-input"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(q);
          }}
        >
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={turns.length ? "Ask a follow-up…" : "Ask Stock Port or type a trade…"}
            aria-label="Ask Stock Port"
            maxLength={200}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" className={`term-go${q.trim() ? " on" : ""}`} aria-label="Send" disabled={busy || !q.trim()}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
        <div className="term-foot">Self-custody · Preview before signing</div>
      </div>
    </div>
  );
}
