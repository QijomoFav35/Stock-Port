"use client";
/** The one message at the bottom of the screen: it takes the last step back, or says that something finished on another page. */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

type Note = { id: number; text: string } & ({ undo: () => void; href?: undefined } | { href: string; undo?: undefined });
let now: Note | undefined;
let id = 0;
const listeners = new Set<() => void>();
const set = (u?: Note) => {
  now = u;
  listeners.forEach((l) => l());
};
export const offerUndo = (text: string, undo: () => void) => set({ id: ++id, text, undo });
export const sayDone = (text: string, href: string) => set({ id: ++id, text, href });
export const clearUndo = () => set(undefined);
export const useUndo = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => now,
    () => undefined,
  );

/** sayDone, but only once the card that started the work is off the screen. While it is there, the card says it itself. */
export function useSayIfAway() {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return useCallback((text: string, href: string) => {
    if (!here.current) sayDone(text, href);
  }, []);
}
