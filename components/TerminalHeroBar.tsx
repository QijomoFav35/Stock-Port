"use client";
/**
 * Home: one quiet input pill under the main buttons. At rest it is just the pill. On focus or typing, a tray of
 * suggestions drops down attached to it (from the page, the US market clock, what your wallet holds and what you
 * type). Up/Down to move, Enter to run, Esc to close. Running opens the terminal (components/TerminalDrawer.tsx).
 */
import SendIcon from "@/components/SendIcon";
import { useEffect, useId, useRef, useState } from "react";
import { useTerminalSuggest } from "@/hooks/useTerminalSuggest";
import { TERMINAL_OPEN, TERMINAL_SHOWN, openTerminal } from "@/lib/terminalBus";

/** Typed into the empty box one after another, so visitors see that this is where they write. */
const EXAMPLES = ["Ask Stock Port or type a trade…", "Buy $20 of Big 7", "What is Nvidia trading at?", "How is my portfolio doing?", "Sell half of my TSLAc"];

/** The text to show in the empty box right now. Types, waits, clears, moves on. Still text when motion is unwanted. */
function useTyping(on: boolean): string {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!on || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(EXAMPLES[0]);
      return;
    }
    let line = 0;
    let n = 0;
    let back = false;
    let timer = 0;
    const step = () => {
      const full = EXAMPLES[line];
      n += back ? -1 : 1;
      setText(`${full.slice(0, n)}|`);
      let wait = back ? 22 : 55 + Math.random() * 45;
      if (!back && n === full.length) {
        back = true;
        wait = 2200;
      } else if (back && n === 0) {
        back = false;
        line = (line + 1) % EXAMPLES.length;
        wait = 350;
      }
      timer = window.setTimeout(step, wait);
    };
    setText("|");
    timer = window.setTimeout(step, 600);
    return () => window.clearTimeout(timer);
  }, [on]);
  return text;
}

export default function TerminalHeroBar() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  const [focused, setFocused] = useState(false);
  const typing = useTyping(!focused && !q);
  const list = useTerminalSuggest(q, open);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  // Whenever the terminal opens (from here, the top bar or Cmd/Ctrl+K), this tray rolls up.
  useEffect(() => {
    const roll = () => {
      setOpen(false);
      setSel(-1);
      input.current?.blur();
    };
    window.addEventListener(TERMINAL_OPEN, roll);
    window.addEventListener(TERMINAL_SHOWN, roll);
    return () => {
      window.removeEventListener(TERMINAL_OPEN, roll);
      window.removeEventListener(TERMINAL_SHOWN, roll);
    };
  }, []);

  const run = (text: string) => {
    const t = text.trim();
    if (!t) return;
    setOpen(false);
    setQ("");
    setSel(-1);
    input.current?.blur();
    openTerminal(t);
  };

  // When the tray opens, lift the page so the whole tray is in view (mobile keyboards cover the bottom half).
  const box = useRef<HTMLDivElement>(null);
  const shown = open && list.length > 0;
  useEffect(() => {
    if (!shown) return;
    const lift = () => {
      const el = box.current?.querySelector(".term-tray") ?? box.current; // the tray floats below the pill
      if (!el) return;
      const r = el.getBoundingClientRect();
      const view = window.visualViewport?.height ?? window.innerHeight;
      const gap = window.innerWidth < 768 ? 96 : 24; // phones have the bottom menu bar
      if (r.bottom > view - gap) window.scrollBy({ top: r.bottom - view + gap, behavior: "smooth" });
    };
    const t = setTimeout(lift, 280); // after the tray and the phone keyboard have opened
    window.visualViewport?.addEventListener("resize", lift);
    return () => {
      clearTimeout(t);
      window.visualViewport?.removeEventListener("resize", lift);
    };
  }, [shown, list.length]);

  return (
    <div ref={box} data-term-keep className={`term-hero${open && list.length ? " open" : ""}`} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <form
        className="term-pill"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const text = sel >= 0 && list[sel] ? list[sel] : q;
          if (text.trim()) run(text);
          else input.current?.focus(); // nothing typed yet: put the cursor in the box
        }}
      >
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(-1);
            setOpen(true);
          }}
          onFocus={() => {
            setFocused(true);
            setOpen(true);
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setSel((s) => Math.min(s + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, -1));
            } else if (e.key === "Escape") {
              setOpen(false);
              setSel(-1);
            }
          }}
          placeholder={typing}
          aria-label="Ask Stock Port or type a trade"
          role="combobox"
          aria-expanded={open && list.length > 0}
          aria-controls={id}
          aria-activedescendant={sel >= 0 ? `${id}-${sel}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          enterKeyHint="go"
          maxLength={200}
        />
        <button type="submit" className="term-go" aria-label="Send">
          <SendIcon />
        </button>
      </form>
      {open && list.length > 0 && (
        <ul className="term-tray" id={id} role="listbox">
          {list.map((s, i) => (
            <li key={s} id={`${id}-${i}`} role="option" aria-selected={i === sel}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => run(s)} className={i === sel ? "on" : undefined}>
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
