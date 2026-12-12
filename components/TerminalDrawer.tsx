"use client";
/**
 * The Stock Port terminal: a floating chat on the right that never blocks the page (no overlay, the page keeps
 * scrolling). Opens from the home pill, the Ask pill in the top bar, or Cmd/Ctrl+K.
 *  - "−", Esc or a tap anywhere on the page minimizes it to a small bubble; the conversation and any trade in
 *    progress stay (the panel stays mounted, just hidden).
 *  - "×" closes it and clears the conversation, so it opens fresh next time.
 * Answers come as plain text, hairline rows of numbers (green up, red down) and at most one action card, which the
 * user reviews and signs. Mounted once, in the layout.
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
  const [mode, setMode] = useState<"closed" | "open" | "min">("closed");
  const panel = useRef<HTMLDivElement>(null);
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
      setMode("open");
      const query = (e as CustomEvent<string | undefined>).detail;
      if (query) void ask(query);
      setTimeout(() => input.current?.focus(), 30);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMode((m) => (m === "open" ? (turnsRef.current.length ? "min" : "closed") : "open"));
        setTimeout(() => input.current?.focus(), 30);
      } else if (e.key === "Escape") setMode((m) => (m === "open" ? (turnsRef.current.length ? "min" : "closed") : m));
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

  // A tap on the page (not on the panel, the home pill or the Ask pill) minimizes; it never clears anything.
  useEffect(() => {
    if (mode !== "open") return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el || panel.current?.contains(el) || el.closest("[data-term-keep]")) return;
      // Wallet popups (Connect, signing) render outside the panel: leave the panel as it is while they're used.
      if (el.closest('[role="dialog"]') || el.closest("#privy-modal-content, w3m-modal, [data-rk]")) return;
      setMode(turnsRef.current.length ? "min" : "closed");
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [mode]);

  const close = () => {
    setMode("closed");
    setTurns([]);
    setQ("");
  };

  if (mode === "closed") return null;

  return (
    <>
      {mode === "min" && (
        <button type="button" className="term-bubble" data-term-keep onClick={() => setMode("open")} aria-label="Open Ask Stock Port">
          <span className="term-bubble-dot" aria-hidden="true" />
          Ask Stock Port
        </button>
      )}
      <div ref={panel} className="term-panel" role="dialog" aria-modal="false" aria-label="Ask Stock Port" hidden={mode !== "open"}>
        <div className="term-head">
          <span>Ask Stock Port</span>
          <span className="term-head-btns">
            <button type="button" onClick={() => setMode("min")} aria-label="Minimize" title="Minimize">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <button type="button" onClick={close} aria-label="Close and clear" title="Close and clear">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        </div>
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
                    {b.action && <TerminalAction a={b.action} onNavigate={() => setMode("min")} />}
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
    </>
  );
}
