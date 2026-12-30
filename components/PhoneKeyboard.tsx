"use client";
/**
 * Tells the styles when a phone's keyboard is up, on every page: `data-kb` on <html>, with --vv-top and --vv-h for the
 * part of the page that is still in view. iPhones leave the page as it is and move the view over it, Chrome on Android
 * shortens only the view, and some browsers shorten the page itself. The bottom menu steps aside in all three.
 */
import { useEffect } from "react";
import { KEYBOARD_REST, isTyping } from "@/lib/phoneKeyboard";

export default function PhoneKeyboard() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia("(pointer: coarse)").matches) return;
    let full = vv.height; // the tallest view so far at this width
    let wide = vv.width;
    let up = false; // the keyboard was seen
    let timer = 0;
    let rest = 0;
    let touched: EventTarget | null = null;
    let at = 0;

    const off = () => {
      window.clearTimeout(timer);
      up = false;
      root.removeAttribute("data-kb");
    };
    // Written when the keyboard has come to rest, and only when its height changed. Never on a scroll: what moves with
    // the view would make the phone move the view again.
    let written = 0;
    const write = () => {
      if (!isTyping(document.activeElement) || Math.abs(vv.height - written) < 2) return;
      written = vv.height;
      root.style.setProperty("--vv-top", `${Math.max(0, vv.offsetTop)}px`);
      root.style.setProperty("--vv-h", `${vv.height}px`);
      window.dispatchEvent(new Event(KEYBOARD_REST));
    };
    const measure = () => {
      if (vv.width !== wide) {
        wide = vv.width; // turned on its side
        full = vv.height;
      }
      full = Math.max(full, vv.height);
      const covered = full - vv.height > 120 && vv.scale < 1.05;
      if (covered) {
        up = true;
        if (isTyping(document.activeElement)) root.setAttribute("data-kb", "");
      }
      // Android's back button puts the keyboard away and leaves the cursor in the field.
      else if (up) {
        off();
        document.querySelector<HTMLElement>("[data-pin] input:focus")?.blur(); // the home box goes back to its place
      }
      window.clearTimeout(rest);
      rest = window.setTimeout(write, 250);
    };
    const into = (e: FocusEvent) => {
      if (!isTyping(e.target)) return;
      window.clearTimeout(timer);
      // A first guess, so the chat's field is above the keyboard from the start and the phone has nothing to move.
      if (!up) {
        written = 0;
        root.style.setProperty("--vv-top", "0px");
        root.style.setProperty("--vv-h", `${Math.round(full * 0.5)}px`);
      }
      // A tap in the field brings the keyboard up. When a script puts the cursor there it may stay away: wait and see.
      if (touched === e.target && Date.now() - at < 1000) root.setAttribute("data-kb", "");
    };
    const touch = (e: Event) => {
      touched = e.target;
      at = Date.now();
    };
    // The keyboard takes a moment to slide away. The menu comes back after it, not on top of it.
    const out = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => !isTyping(document.activeElement) && off(), 300);
    };
    // Back from the keyboard: a tap in the field that already has the cursor.
    const tap = (e: Event) => isTyping(e.target) && e.target === document.activeElement && root.setAttribute("data-kb", "");

    document.addEventListener("pointerdown", touch, true);
    document.addEventListener("focusin", into);
    document.addEventListener("focusout", out);
    document.addEventListener("click", tap);
    vv.addEventListener("resize", measure);
    return () => {
      off();
      document.removeEventListener("pointerdown", touch, true);
      document.removeEventListener("focusin", into);
      document.removeEventListener("focusout", out);
      document.removeEventListener("click", tap);
      vv.removeEventListener("resize", measure);
      window.clearTimeout(rest);
    };
  }, []);
  return null;
}
