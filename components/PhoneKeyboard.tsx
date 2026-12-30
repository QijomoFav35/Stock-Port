"use client";
/**
 * Tells the styles when a phone's keyboard is up, on every page: `data-kb` on <html>, with --vv-top and --vv-h for the
 * part of the page that is still in view. iPhones leave the page as it is and move the view over it, Chrome on Android
 * shortens only the view, and some browsers shorten the page itself. The bottom menu steps aside in all three.
 */
import { useEffect } from "react";
import { KEYBOARD_MOVE, isTyping } from "@/lib/phoneKeyboard";

export default function PhoneKeyboard() {
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    if (!vv || !window.matchMedia("(pointer: coarse)").matches) return;
    let full = vv.height; // the tallest view so far at this width
    let wide = vv.width;
    let up = false; // the keyboard was seen
    let timer = 0;
    let touched: EventTarget | null = null;
    let at = 0;

    const off = () => {
      window.clearTimeout(timer);
      up = false;
      root.removeAttribute("data-kb");
    };
    const measure = () => {
      if (vv.width !== wide) {
        wide = vv.width; // turned on its side
        full = vv.height;
      }
      full = Math.max(full, vv.height);
      root.style.setProperty("--vv-top", `${Math.max(0, vv.offsetTop)}px`);
      root.style.setProperty("--vv-h", `${vv.height}px`);
      const covered = full - vv.height > 120 && vv.scale < 1.05;
      if (covered) {
        up = true;
          }
      // Android's back button puts the keyboard away and leaves the cursor in the field.
      else if (up) off();
      if (!covered || isTyping(document.activeElement)) window.dispatchEvent(new Event(KEYBOARD_MOVE));
    };
    const into = (e: FocusEvent) => {
      if (!isTyping(e.target)) return;
      window.clearTimeout(timer);
      measure();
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
    vv.addEventListener("scroll", measure);
    return () => {
      off();
      document.removeEventListener("pointerdown", touch, true);
      document.removeEventListener("focusin", into);
      document.removeEventListener("focusout", out);
      document.removeEventListener("click", tap);
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, []);
  return null;
}
