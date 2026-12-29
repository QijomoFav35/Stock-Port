"use client";
/** The one message at the bottom of the screen that offers to take the last step back. */
import { useSyncExternalStore } from "react";

type Undo = { id: number; text: string; undo: () => void };
let now: Undo | undefined;
let id = 0;
const listeners = new Set<() => void>();
const set = (u?: Undo) => {
  now = u;
  listeners.forEach((l) => l());
};
export const offerUndo = (text: string, undo: () => void) => set({ id: ++id, text, undo });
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
