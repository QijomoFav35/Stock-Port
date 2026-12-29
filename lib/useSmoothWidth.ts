"use client";
/** A button that grows or shrinks to fit its new words. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { resize } from "@/lib/motion";

export function useSmoothWidth<T extends HTMLElement>(words: string) {
  const ref = useRef<T>(null);
  /** The width on screen, also halfway through a change. */
  const was = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (ref.current && was.current) resize(ref.current, "width", was.current);
  }, [words]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      was.current = el.offsetWidth;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return ref;
}
