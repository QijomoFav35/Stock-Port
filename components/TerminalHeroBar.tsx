"use client";
/**
 * Home: one box for finding a stock and for asking. At rest it is just the pill. On focus or typing, a tray drops down
 * attached to it: matching stocks and baskets open their page, the questions under them open the terminal
 * (components/TerminalDrawer.tsx). Up/Down to move, Enter to run, Esc to close.
 */
import SendIcon from "@/components/SendIcon";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AssetLogo, AssetStack } from "@/components/AssetPanel";
import { useTerminalSuggest } from "@/hooks/useTerminalSuggest";
import { UNIVERSE } from "@/lib/baskets";
import type { BoxLines } from "@/lib/liveIdeas";
import { companyName, ticker } from "@/lib/companies";
import { find, meant } from "@/lib/find";
import { useRegion } from "@/hooks/usePerpsOn";
import { KEYBOARD_REST } from "@/lib/phoneKeyboard";
import { TURNS, ideas, type Idea } from "@/lib/promptIdeas";
import { TERMINAL_OPEN, TERMINAL_SHOWN, openTerminal } from "@/lib/terminalBus";
import { useTr } from "@/components/LangProvider";

/** Typed into the empty box one after another, so visitors see that this is where they write. */
const HINT = "Search a stock or ask anything";

const onTouch = () => window.matchMedia("(pointer: coarse)").matches;

type Choice = { key: string; /** What the line says, when that isn't what it asks. */ text?: string; stock?: string; basket?: { name: string; legs: string[] }; href?: string; ask?: string };

/** Pages that match what is typed, then questions. Five lines at most. */
function choices(q: string, asks: string[], clear?: string): Choice[] {
  const hit = q.trim() ? find(q) : { stocks: [], baskets: [] };
  const named = hit.baskets.filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase()));
  return [
    ...hit.stocks.slice(0, 3).map((s) => ({ key: s, stock: s, href: `/stocks/${s.toLowerCase()}` })),
    ...named.slice(0, 2).map((b) => ({ key: b.id, basket: { name: b.name, legs: b.legs.map((l) => l.symbol as string) }, href: `/baskets?basket=${b.id}` })),
    ...[...new Set([...(clear ? [`What is ${companyName(clear)} trading at?`] : []), ...asks])].map((a) => ({ key: a, ask: a })),
  ].slice(0, 5);
}

/** The text to show in the empty box right now. Types, waits, clears, moves on. Still text when motion is unwanted. */
function useTyping(on: boolean, hint: string, examples: string[]): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const lines = [hint, ...examples];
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
  }, [on, hint, examples]);
  return text;
}

/**
 * The blinking cursor on phones. An iPhone draws its own on a layer above the page, and it was left on the box's edge when
 * the box moved (Ace's iPhone, Dec 30 and 31). So that one is hidden (caret-color in globals.css) and this one is part of
 * the box: it can't be anywhere else.
 */
function Cursor({ field, q }: { field: React.RefObject<HTMLInputElement | null>; q: string }) {
  const [x, setX] = useState<number>();
  useEffect(() => {
    const el = field.current;
    const pen = document.createElement("canvas").getContext("2d");
    if (!el || !pen) return;
    const place = () => {
      const css = getComputedStyle(el);
      pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      const at = pen.measureText(el.value.slice(0, el.selectionEnd ?? el.value.length)).width - el.scrollLeft;
      setX(el.offsetLeft + Math.max(0, Math.min(at, el.clientWidth - 2)));
    };
    place();
    const frame = requestAnimationFrame(place); // the phone scrolls a long text after the letter
    document.addEventListener("selectionchange", place);
    el.addEventListener("select", place);
    el.addEventListener("scroll", place);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", place);
      el.removeEventListener("select", place);
      el.removeEventListener("scroll", place);
    };
  }, [field, q]);
  return x === undefined ? null : <span key={q} className="term-cursor" style={{ left: x }} aria-hidden />;
}

/** The company or basket, in place of {0}. */
const nameOf = (name: string) => ((UNIVERSE as readonly string[]).includes(name) ? companyName(name) : name);

/** `start`: the lines of the moment, from the server's memory (lib/liveIdeas.ts). */
export default function TerminalHeroBar({ start }: { start: BoxLines }) {
  const tr = useTr();
  const may = useRegion();
  const [lines, setLines] = useState(start);
  const [opened, setOpened] = useState(0);
  // The same on the server and in the browser at first, then a random start.
  const [turn, setTurn] = useState(0);
  useEffect(() => setTurn(Math.floor(Math.random() * TURNS)), []);
  const say = useCallback((x: Idea) => tr(x.text.replace("{0}", x.name ? tr(nameOf(x.name)) : "").replace("{1}", x.num ?? "")), [tr]);
  const samples = useMemo(() => ideas(opened, turn, lines.live, lines.cases, may).map(say), [opened, turn, lines, may, say]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [picked, setSel] = useState<number>(); // undefined: nothing moved yet, so a clear match is ready for Enter
  const router = useRouter();
  const [focused, setFocused] = useState(false);
  const typing = useTyping(!focused && !q, tr(HINT), samples);
  const clear = meant(q);
  const typed = useTerminalSuggest(q, open);
  const list: Choice[] = q.trim() ? choices(q, typed, clear) : ideas(opened, turn, lines.live, lines.cases, may).map((x) => ({ key: x.text + x.name, text: say(x), href: x.href }));
  const sel = Math.min(picked ?? (!q.trim() ? -1 : list.findIndex((c) => (clear ? c.stock === clear : c.basket?.name.toLowerCase() === q.trim().toLowerCase()))), list.length - 1);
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

  const box = useRef<HTMLDivElement>(null);
  const shown = open && list.length > 0;

  // A page left open keeps up: every five minutes and when the tab is opened again, never while the box is in use.
  useEffect(() => {
    if (focused) return;
    let dead = false;
    let last = Date.now();
    const renew = () => {
      if (document.hidden || Date.now() - last < 4 * 60_000) return;
      last = Date.now();
      fetch("/api/terminal/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
        .then((r) => (r.ok ? r.json() : undefined))
        .then((x?: BoxLines) => !dead && x?.live && setLines({ live: x.live, cases: x.cases }))
        .catch(() => {});
    };
    const timer = setInterval(renew, 5 * 60_000);
    document.addEventListener("visibilitychange", renew);
    return () => {
      dead = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [focused]);

  // Desktop: scroll just enough to show the whole tray.
  useEffect(() => {
    if (!shown || onTouch()) return;
    const t = setTimeout(() => {
      const r = box.current?.querySelector(".term-tray")?.getBoundingClientRect();
      if (r && r.bottom > window.innerHeight - 24) window.scrollBy({ top: r.bottom - window.innerHeight + 24, behavior: "smooth" });
    }, 60);
    return () => clearTimeout(t);
  }, [shown, list.length]);

  // Phones: while someone types, the box is pinned under the top bar, over a plain backdrop, and its tray ends above the
  // keyboard. The page behind it never scrolls (see lib/phoneKeyboard.ts for why it must not).
  const [pin, setPin] = useState(false);
  /** The tray with five lines, the pill and some air: the box goes up only as far as these need above the keyboard. */
  const NEEDS = 340;
  const barBottom = () => document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
  const toTop = () => {
    const el = box.current;
    if (!el || !onTouch()) return;
    const slot = el.parentElement!;
    if (slot.hasAttribute("data-pin")) return; // there already
    slot.style.height = `${el.offsetHeight}px`; // keeps its place in the page
    const free = window.innerHeight * 0.56; // about where a keyboard begins
    const top = Math.max(Math.max(barBottom(), 0) + 12, Math.min(el.getBoundingClientRect().top, free - NEEDS));
    slot.style.setProperty("--pin-top", `${top}px`);
    slot.style.setProperty("--tray-h", `${Math.max(132, free - top - el.offsetHeight - 16)}px`);
    slot.setAttribute("data-pin", ""); // at once, so the phone finds the field in view before it brings up the keyboard
    setPin(true);
  };
  useEffect(() => {
    if (!pin) return;
    const fit = () => {
      const el = box.current;
      const slot = el?.parentElement;
      const vv = window.visualViewport;
      if (!el || !slot || !vv) return;
      // The box stays where it is, unless the phone has moved the view past it.
      const was = parseFloat(slot.style.getPropertyValue("--pin-top"));
      const top = Math.max(was, vv.offsetTop + 12);
      slot.style.setProperty("--pin-top", `${top}px`);
      slot.style.setProperty("--tray-h", `${Math.max(132, vv.offsetTop + vv.height - top - el.offsetHeight - 24)}px`);
    };
    window.addEventListener(KEYBOARD_REST, fit);
    return () => window.removeEventListener(KEYBOARD_REST, fit);
  }, [pin]);
  // A tap on an iPhone: the box goes to its place first and gets the cursor after. The other way round the phone draws
  // the cursor where the box was. preventScroll keeps the phone from moving the view, so the box needs no second move.
  const touch = useRef<{ x: number; y: number; at: number }>(undefined);
  const tapped = (e: React.TouchEvent<HTMLInputElement>) => {
    const from = touch.current;
    const to = e.changedTouches[0];
    touch.current = undefined;
    if (!from || !to || document.activeElement === e.currentTarget) return;
    if (Date.now() - from.at > 500 || Math.hypot(to.clientX - from.x, to.clientY - from.y) > 10) return; // a long press or a scroll
    e.preventDefault();
    toTop();
    box.current?.getBoundingClientRect(); // in place now, not at the next frame
    e.currentTarget.focus({ preventScroll: true });
  };
  const letGo = () => {
    const slot = box.current?.parentElement;
    slot?.removeAttribute("data-pin");
    slot?.style.removeProperty("height");
    setPin(false);
  };

  return (
    <div
      className="term-slot"
      data-pin={pin ? "" : undefined}
      onPointerDown={(e) => {
        // A tap beside the box puts it back. An iPhone doesn't take the cursor out by itself.
        if (pin && e.target === e.currentTarget) input.current?.blur();
      }}
    >
    <div ref={box} data-term-keep className={`term-hero${open && list.length ? " open" : ""}`} onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setOpen(false);
        letGo();
      }}>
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
          onTouchStart={(e) => {
            const t = e.touches[0];
            touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : undefined;
          }}
          onTouchEnd={tapped}
          onFocus={() => {
            setFocused(true);
            setOpen(true);
            toTop();
          }}
          onBlur={() => {
            setFocused(false);
            setOpened((n) => n + 1); // other lines next time
          }}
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
        {focused && <Cursor field={input} q={q} />}
        <button type="submit" className="term-go" aria-label={tr("Send")}>
          <SendIcon />
        </button>
      </form>
      {open && list.length > 0 && (
        <ul className="term-tray" id={id} role="listbox">
          {list.map((c, i) => (
            <li key={c.key} id={`${id}-${i}`} role="option" aria-selected={i === sel}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => run(c)} className={`${c.stock || c.basket ? "term-page" : ""}${i === sel ? " on" : ""}`}>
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
                  c.text ?? c.ask
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
    </div>
  );
}
