"use client";
/** How the site answers a touch, in one place: buttons press in and spring back, folds open smoothly, main buttons lean toward the mouse. */
import { useEffect } from "react";
import { calm, resize } from "@/lib/motion";

const PRESS = "button, .btn, .pilltabs > a, .mnav a, .new-pill, a.glide";
const LEAN = 5; // pixels at most

export default function Touch() {
  useEffect(() => {
    let held: { el: HTMLElement; to: number; at: number } | undefined;
    const run = (el: HTMLElement, frames: Keyframe[], duration: number, stay = false) => {
      const now = getComputedStyle(el).scale;
      for (const a of el.getAnimations()) if (a.id === "press") a.cancel();
      el.animate([{ scale: now === "none" ? 1 : now }, ...frames], { id: "press", duration, easing: "ease-out", fill: stay ? "forwards" : "none" });
    };
    const down = (e: PointerEvent) => {
      if (e.button || calm()) return;
      const el = (e.target as Element).closest?.<HTMLElement>(PRESS);
      if (!el || el.matches(":disabled, .grip")) return;
      // A wide button moves as many pixels as a small one, not as many percent.
      const to = Math.max(0.9, 1 - 7 / Math.max(70, el.offsetWidth));
      held = { el, to, at: performance.now() };
      run(el, [{ scale: to }], 90, true);
    };
    const up = () => {
      if (!held) return;
      const { el, to, at } = held;
      held = undefined;
      const over = 1 + (1 - to) * 0.35;
      // A quick tap still shows the whole press.
      if (performance.now() - at < 90) run(el, [{ scale: to, offset: 0.25 }, { scale: over, offset: 0.7 }, { scale: 1 }], 330);
      else run(el, [{ scale: over, offset: 0.6 }, { scale: 1 }], 260);
    };

    /** Every fold on the site is a plain <details>. It works without this, only not smoothly. */
    const closing = new WeakSet<Element>();
    const fold = (e: MouseEvent) => {
      const sum = (e.target as Element).closest?.("summary");
      const box = sum?.parentElement;
      if (!sum || !(box instanceof HTMLDetailsElement) || e.defaultPrevented || calm() || (e.target as Element).closest("a, button")) return;
      e.preventDefault();
      const from = box.getBoundingClientRect().height;
      if (box.open && !closing.has(box)) {
        closing.add(box);
        box.dataset.closing = "";
        const css = getComputedStyle(box);
        const edge = [css.paddingTop, css.paddingBottom, css.borderTopWidth, css.borderBottomWidth].reduce((s, v) => s + parseFloat(v), 0);
        resize(box, "height", from, sum.getBoundingClientRect().height + edge, () => {
          closing.delete(box);
          delete box.dataset.closing;
          box.open = false;
        });
      } else {
        closing.delete(box);
        delete box.dataset.closing;
        box.open = true;
        resize(box, "height", from);
      }
    };

    const mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
    let near: HTMLElement | undefined;
    const lean = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !mouse.matches || calm()) return;
      const el = (e.target as Element).closest?.<HTMLElement>(".magnet") ?? undefined;
      if (near && near !== el) near.style.translate = "";
      near = el;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const part = (at: number, start: number, size: number) => Math.max(-1, Math.min(1, (at - start - size / 2) / (size / 2))) * LEAN;
      el.style.translate = `${part(e.clientX, r.left, r.width).toFixed(1)}px ${(part(e.clientY, r.top, r.height) * 0.6).toFixed(1)}px`;
    };
    const rest = () => {
      if (near) near.style.translate = "";
      near = undefined;
    };

    document.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    document.addEventListener("click", fold);
    document.addEventListener("pointermove", lean, { passive: true });
    document.documentElement.addEventListener("pointerleave", rest);
    return () => {
      document.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("click", fold);
      document.removeEventListener("pointermove", lean);
      document.documentElement.removeEventListener("pointerleave", rest);
    };
  }, []);
  return null;
}
