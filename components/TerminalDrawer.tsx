"use client";
/**
 * The Stock Port terminal: a floating chat on the right that never blocks the page (no overlay, the page keeps
 * scrolling). Opens from the home pill, the Ask pill in the top bar, or Cmd/Ctrl+K.
 *  - "−", Esc or a tap anywhere on the page minimizes it to a small bubble; the conversation and any trade in
 *    progress stay (the panel stays mounted, just hidden).
 *  - "×" closes it and clears the conversation, so it opens fresh next time.
 * Answers come as plain text, hairline rows of numbers (green up, red down) and at most one action card, which the
 * user reviews and signs. Loaded by TerminalSlot, in the layout.
 */
import SendIcon from "@/components/SendIcon";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { resolveSigner } from "@/lib/signer";
import { isUserRejection } from "@/lib/walletCaps";
import { privyLogin } from "@/lib/privyBus";
import { usePathname } from "next/navigation";
import { TERMINAL_OPEN, TERMINAL_SHOWN, signInMessage } from "@/lib/terminalBus";
import TerminalAction from "@/components/TerminalActions";
import type { TerminalBlock } from "@/lib/terminalTools";
import { useTr } from "@/components/LangProvider";

type Turn = { role: "user"; text: string } | { role: "assistant"; blocks: TerminalBlock[]; followUps?: string[] };

const pct = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)}%`;
const asText = (t: Turn) => (t.role === "user" ? t.text : t.blocks.map((b) => [b.text, b.title, b.action && JSON.stringify({ ...b.action, stocks: undefined })].filter(Boolean).join(" ")).join(" ").slice(0, 600));

/** Mounted by TerminalSlot the first time it is opened, so it starts open. `openWith` is what was typed. */
export default function TerminalDrawer({ openWith }: { openWith?: string }) {
  const tr = useTr();
  const [mode, setMode] = useState<"closed" | "open" | "min">("open");
  const panel = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  // undefined = not checked yet, null = not signed in, else the signed-in wallet (lib/terminalAuth.ts).
  const [session, setSession] = useState<string | null>();
  const [signing, setSigning] = useState(false);
  const [gateErr, setGateErr] = useState<string>();
  const pending = useRef<string>(openWith); // runs right after sign-in
  const ready = !!address && !!session && session.toLowerCase() === address.toLowerCase();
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
            path,
          }),
        });
        if (res.status === 401) {
          setSession(null);
          setTurns((cur) => cur.slice(0, -1));
          pending.current = t;
          return;
        }
        const j = (await res.json().catch(() => ({}))) as { blocks?: TerminalBlock[]; message?: string; followUps?: string[] };
        const blocks = j.blocks?.length ? j.blocks : [{ text: res.status === 429 ? "Too many requests. Wait a moment and try again." : (j.message ?? "Something went wrong. Try again.") }];
        setTurns((cur) => [...cur, { role: "assistant", blocks, followUps: j.followUps }]);
      } catch {
        setTurns((cur) => [...cur, { role: "assistant", blocks: [{ text: "Couldn't reach Stock Port. Check your connection and try again." }] }]);
      } finally {
        setBusy(false);
      }
    },
    [path, busy],
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      setMode("open");
      const query = (e as CustomEvent<string | undefined>).detail;
      if (query) {
        if (readyRef.current) void ask(query);
        else pending.current = query; // runs right after sign-in
      }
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
    const t = setTimeout(() => input.current?.focus(), 30);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, busy]);

  // Tell the rest of the page (the home tray rolls up) whenever the panel shows.
  useEffect(() => {
    if (mode === "open") window.dispatchEvent(new Event(TERMINAL_SHOWN));
  }, [mode]);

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

  // Is there a terminal session for this browser? Checked when the panel opens or the wallet changes.
  useEffect(() => {
    if (mode === "closed") return;
    let live = true;
    fetch("/api/terminal/session")
      .then((r) => r.json())
      .then((j: { wallet: string | null }) => live && setSession(j.wallet))
      .catch(() => live && setSession(null));
    return () => {
      live = false;
    };
  }, [mode === "closed", address]); // eslint-disable-line react-hooks/exhaustive-deps

  const readyRef = useRef(false);
  readyRef.current = ready;
  // A request typed before sign-in runs as soon as the session is ready.
  useEffect(() => {
    if (ready && pending.current) {
      const q0 = pending.current;
      pending.current = undefined;
      void ask(q0);
    }
  }, [ready, ask]);

  const signIn = async () => {
    if (!address) return;
    setSigning(true);
    setGateErr(undefined);
    try {
      const wc = await resolveSigner(walletClient);
      const issuedAt = new Date().toISOString();
      const nonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
      const message = signInMessage(address, issuedAt, nonce);
      const signature = await wc.signMessage({ account: address, message });
      const res = await fetch("/api/terminal/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address, issuedAt, nonce, signature }),
      });
      const j = (await res.json().catch(() => ({}))) as { wallet?: string; error?: string };
      if (!res.ok || !j.wallet) throw new Error(j.error ?? "Sign-in failed. Try again.");
      setSession(j.wallet);
    } catch (e) {
      if (!isUserRejection(e)) setGateErr((e as Error).message);
    } finally {
      setSigning(false);
    }
  };

  // Closed or made small: the keyboard goes to the bubble, or back to whatever opened the chat.
  const opener = useRef<HTMLElement | null>(null);
  const bubble = useRef<HTMLButtonElement>(null);
  const was = useRef(mode);
  useEffect(() => {
    const now = document.activeElement as HTMLElement | null;
    const lost = !now || now === document.body || !now.isConnected || !now.getClientRects().length;
    if (was.current === "open" && mode !== "open" && lost) (mode === "min" ? bubble.current : opener.current)?.focus();
    was.current = mode;
  }, [mode]);
  useEffect(() => {
    const keep = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (!panel.current?.contains(el) && el !== bubble.current) opener.current = el;
    };
    // The chat loads on first use, so what opened it had the keyboard before this ran.
    opener.current ??= document.activeElement as HTMLElement | null;
    document.addEventListener("focusin", keep);
    return () => document.removeEventListener("focusin", keep);
  }, []);

  const close = () => {
    setMode("closed");
    setTurns([]);
    setQ("");
  };

  if (mode === "closed") return null;

  return (
    <>
      {mode === "min" && (
        <button ref={bubble} type="button" className="term-bubble" data-term-keep onClick={() => setMode("open")} aria-label={tr("Open Stock Port Terminal")}>
          <span className="term-bubble-dot" aria-hidden="true" />{tr("Terminal")}</button>
      )}
      <div ref={panel} className="term-panel" role="dialog" aria-modal="false" aria-label={tr("Stock Port Terminal")} hidden={mode !== "open"}>
        <div className="term-head">
          <span>{tr("Stock Port Terminal")}</span>
          <span className="term-head-btns">
            <button type="button" onClick={() => setMode("min")} aria-label={tr("Minimize")} title={tr("Minimize")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
            <button type="button" onClick={close} aria-label={tr("Close and clear")} title={tr("Close and clear")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        </div>
        {!ready ? (
          <div className="term-gate">
            {!address ? (
              <p className="term-text">
                <button type="button" className="term-link" onClick={() => privyLogin()}>{tr("Connect a wallet")}</button>{" "}{tr("or sign in with email to continue.")}</p>
            ) : session === undefined ? (
              <p className="term-text">{tr("Checking…")}</p>
            ) : (
              <>
                <p className="term-text">{tr("Sign once to verify this wallet. Free, no transaction.")}</p>
                <button className="btn btn-blue term-btn" onClick={signIn} disabled={signing} aria-busy={signing || undefined}>
                  {signing ? tr("Confirm in wallet…") : tr("Sign in")}
                </button>
              </>
            )}
            {gateErr && <p className="err term-err">{tr(gateErr)}</p>}
            {pending.current && <p className="term-sub">{tr("Your request runs after you sign in.")}</p>}
          </div>
        ) : (
        <>
        <div className="term-log" aria-live="polite">
          {turns.length === 0 && <p className="term-empty">{tr("Ask about prices or your portfolio, or type a trade like “Buy $50 of Chip Port”.")}</p>}
          {turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="term-q">
                {tr(t.text)}
              </div>
            ) : (
              <div key={i} className="term-a">
                {t.blocks.map((b, j) => (
                  <div key={j} className="term-block">
                    {b.text && <p className="term-text">{tr(b.text)}</p>}
                    {b.rows && (
                      <div className="term-rows">
                        {b.title && <div className="term-rows-h">{tr(b.title)}</div>}
                        {b.rows.map((r, k) => (
                          <div key={k} className="term-row">
                            <span>
                              {tr(r.label)}
                              {r.sub && <span className="term-sub"> · {tr(r.sub)}</span>}
                            </span>
                            <span className="num">
                              {tr(r.value)}
                              {r.delta !== undefined && <span className={`term-d ${r.delta >= 0 ? "up" : "down"}`}>{pct(r.delta)}</span>}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {b.action && <TerminalAction a={b.action} onNavigate={() => setMode("min")} />}
                  </div>
                ))}
                {/* Next steps, only under the latest answer. */}
                {i === turns.length - 1 && !busy && t.followUps && t.followUps.length > 0 && (
                  <div className="term-follow">
                    {t.followUps.map((f) => (
                      <button key={f} type="button" onClick={() => void ask(f)}>
                        {tr(f)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
          {busy && <div className="term-thinking">{tr("Thinking…")}</div>}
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
            placeholder={turns.length ? tr("Ask a follow-up…") : tr("Ask Stock Port or type a trade…")}
            aria-label={tr("Ask Stock Port")}
            maxLength={200}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" className="term-go" aria-label={tr("Send")} disabled={busy || !q.trim()}>
            <SendIcon />
          </button>
        </form>
        </>
        )}
      </div>
    </>
  );
}
