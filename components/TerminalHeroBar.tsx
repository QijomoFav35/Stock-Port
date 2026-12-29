"use client";
/**
 * Home: one box for finding a stock and for asking. At rest it is just the pill. On focus or typing, a tray drops down
 * attached to it: matching stocks and baskets open their page, the questions under them open the terminal
 * (components/TerminalDrawer.tsx). Up/Down to move, Enter to run, Esc to close.
 */
import SendIcon from "@/components/SendIcon";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AssetLogo, AssetStack } from "@/components/AssetPanel";
import { useTerminalSuggest } from "@/hooks/useTerminalSuggest";
import { companyName, ticker } from "@/lib/companies";
import { find, meant } from "@/lib/find";
import { TERMINAL_OPEN, TERMINAL_SHOWN, openTerminal } from "@/lib/terminalBus";
import { useTr } from "@/components/LangProvider";

/** Typed into the empty box one after another, so visitors see that this is where they write. */
const HINT = "Search a stock or ask anything";
const EXAMPLES = ["Buy $20 of Big 7", "What is Nvidia trading at?", "How is my portfolio doing?", "Sell half of my TSLAc"];

type Choice = { key: string; stock?: string; basket?: { name: string; legs: string[] }; href?: string; ask?: string };

/** Pages that match what is typed, then questions. Six lines at most. */
function choices(q: string, asks: string[], clear?: string): Choice[] {
  const hit = q.trim() ? find(q) : { stocks: [], baskets: [] };
  const named = hit.baskets.filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase()));
  return [
    ...hit.stocks.slice(0, 3).map((s) => ({ key: s, stock: s, href: `/stocks/${s.toLowerCase()}` })),
    ...named.slice(0, 2).map((b) => ({ key: b.id, basket: { name: b.name, legs: b.legs.map((l) => l.symbol as string) }, href: `/baskets?basket=${b.id}` })),
    ...[...new Set([...(clear ? [`What is ${companyName(clear)} trading at?`] : []), ...asks])].map((a) => ({ key: a, ask: a })),
  ].slice(0, 6);
}

/** The text to show in the empty box right now. Types, waits, clears, moves on. Still text when motion is unwanted. */
function useTyping(on: boolean, hint: string): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const lines = [hint, ...EXAMPLES];
    if (!on || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setText(hint);
      return;
    }
    let line = 0;
    let n = 0;
    let back = false;
    let timer = 0;
    const step = () => {
      const full = lines[line];
      n += back ? -1 : 1;
      setText(`${full.slice(0, n)}|`);
      let wait = back ? 22 : 55 + Math.random() * 45;
      if (!back && n === full.length) {
        back = true;
        wait = 2200;
      } else if (back && n === 0) {
        back = false;
        line = (line + 1) % lines.length;
        wait = 350;
      }
      timer = window.setTimeout(step, wait);
    };
    setText("|");
    timer = window.setTimeout(step, 600);
    return () => window.clearTimeout(timer);
  }, [on, hint]);
  return text;
}

export default function TerminalHeroBar() {
  const tr = useTr();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [picked, setSel] = useState<number>(); // undefined: nothing moved yet, so a clear match is ready for Enter
  const router = useRouter();
  const [focused, setFocused] = useState(false);
  const typing = useTyping(!focused && !q, tr(HINT));
  const clear = meant(q);
  const list = choices(q, useTerminalSuggest(q, open), clear);
  const sel = Math.min(picked ?? list.findIndex((c) => (clear ? c.stock === clear : c.basket?.name.toLowerCase() === q.trim().toLowerCase())), list.length - 1);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  // Whenever the terminal opens (from here, the top bar or Cmd/Ctrl+K), this tray rolls up.
  useEffect(() => {
    const roll = () => {
      setOpen(false);
      setSel(undefined);
      input.current?.blur();
    };
    window.addEventListener(TERMINAL_OPEN, roll);
    window.addEventListener(TERMINAL_SHOWN, roll);
    return () => {
      window.removeEventListener(TERMINAL_OPEN, roll);
      window.removeEventListener(TERMINAL_SHOWN, roll);
    };
  }, []);

  const run = (c: Choice) => {
    const t = c.ask?.trim();
    if (!t && !c.href) return;
    setOpen(false);
    setQ("");
    setSel(undefined);
    input.current?.blur();
    if (c.href) router.push(c.href);
    else if (t) openTerminal(t);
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
          if (sel >= 0 && list[sel]) run(list[sel]);
          else if (q.trim()) run({ key: "typed", ask: q });
          else input.current?.focus(); // nothing typed yet: put the cursor in the box
        }}
      >
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(undefined);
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
              setSel(Math.min(sel + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel(Math.max(sel - 1, -1));
            } else if (e.key === "Escape") {
              setOpen(false);
              setSel(undefined);
            }
          }}
          placeholder={typing}
          aria-label={tr("Search a stock or ask Stock Port")}
          role="combobox"
          aria-expanded={open && list.length > 0}
          aria-controls={id}
          aria-activedescendant={sel >= 0 ? `${id}-${sel}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          enterKeyHint="go"
          maxLength={200}
        />
        <button type="submit" className="term-go" aria-label={tr("Send")}>
          <SendIcon />
        </button>
      </form>
      {open && list.length > 0 && (
        <ul className="term-tray" id={id} role="listbox">
          {list.map((c, i) => (
            <li key={c.key} id={`${id}-${i}`} role="option" aria-selected={i === sel}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => run(c)} className={`${c.href ? "term-page" : ""}${i === sel ? " on" : ""}`}>
                {c.stock ? (
                  <>
                    <AssetLogo symbol={c.stock} size={28} />
                    {tr(companyName(c.stock))} <span className="muted">{tr(ticker(c.stock))}</span>
                  </>
                ) : c.basket ? (
                  <>
                    <AssetStack symbols={c.basket.legs} size={28} />
                    {tr(c.basket.name)} <span className="muted">{tr("Basket")}</span>
                  </>
                ) : (
                  c.ask
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
