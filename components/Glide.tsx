"use client";
/**
 * The marker that travels between tabs. Put it first inside the row of tabs. It remembers its last place by `id`, so it
 * also travels when each tab is a page of its own. Until it runs, the picked tab keeps its own background.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { calm, slideIn } from "@/lib/motion";

const PICKED = ':scope > :is([aria-current], [aria-selected="true"], [aria-pressed="true"])';
const last = new Map<string, { x: number; w: number; n: number; at: number }>();
const useLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function Glide({ id, slide = true }: { id: string; /** Move what comes after the tabs too. */ slide?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const place = useRef<{ x: number; w: number; n: number }>(undefined);

  // On every render: the picked tab may have changed.
  useLayout(() => {
    const dot = ref.current;
    const row = dot?.parentElement;
    const tab = row?.querySelector<HTMLElement>(PICKED);
    if (!dot || !row) return;
    if (!tab) {
      delete row.dataset.glide;
      return;
    }
    const to = { x: tab.offsetLeft, w: tab.offsetWidth, n: [...row.children].indexOf(tab) };
    const kept = last.get(id);
    const from = place.current ?? (kept && Date.now() - kept.at < 5000 ? kept : undefined);
    const put = (p: { x: number; w: number }) => {
      dot.style.transform = `translateX(${p.x}px)`;
      dot.style.width = `${p.w}px`;
    };
    row.dataset.glide = ""; // shows the marker, so the start below counts
    if (!place.current) {
      dot.style.transition = "none";
      put(from ?? to);
      void dot.offsetWidth; // start here
      dot.style.transition = "";
    }
    put(to);
    // Long words can make the row wider than a phone: bring the picked tab fully into view.
    if (row.scrollWidth > row.clientWidth && place.current?.n !== to.n) row.scrollTo({ left: to.x - (row.clientWidth - to.w) / 2, behavior: place.current && !calm() ? "smooth" : "instant" });
    place.current = to;
    last.set(id, { ...to, at: Date.now() });
    if (slide && from && from.n !== to.n) {
      const next: Element[] = [];
      for (let el = row.nextElementSibling; el; el = el.nextElementSibling) if (!el.hasAttribute("aria-hidden")) next.push(el);
      slideIn(next, to.n > from.n ? 1 : -1);
    }
  });

  // The time someone left these tabs. Coming back much later is not a step from one tab to the next.
  useEffect(
    () => () => {
      const p = last.get(id);
      if (p) p.at = Date.now();
    },
    [id],
  );

  // A new width of the row or of a word is not a choice: follow it at once.
  useEffect(() => {
    const dot = ref.current;
    const row = dot?.parentElement;
    if (!dot || !row) return;
    let first = true;
    const watch = new ResizeObserver(() => {
      if (first) return void (first = false);
      const tab = row.querySelector<HTMLElement>(PICKED);
      if (!tab || !place.current || (place.current.x === tab.offsetLeft && place.current.w === tab.offsetWidth)) return;
      dot.style.transition = "none";
      dot.style.transform = `translateX(${tab.offsetLeft}px)`;
      dot.style.width = `${tab.offsetWidth}px`;
      void dot.offsetWidth;
      dot.style.transition = "";
      place.current = { ...place.current, x: tab.offsetLeft, w: tab.offsetWidth };
    });
    for (const el of [row, ...row.children]) if (el !== dot) watch.observe(el);
    return () => watch.disconnect();
  }, []);

  return <span ref={ref} className="tab-dot" aria-hidden="true" />;
}
