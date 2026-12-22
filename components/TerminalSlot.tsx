"use client";
/** Loads the terminal the first time it is opened (home box or Cmd/Ctrl+K), with whatever was typed. */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { TERMINAL_OPEN } from "@/lib/terminalBus";

const TerminalIsland = dynamic(() => import("@/components/TerminalIsland"), { ssr: false });

export default function TerminalSlot() {
  const [first, setFirst] = useState<{ q?: string }>();
  useEffect(() => {
    if (first) return; // from here on the drawer listens for itself
    const open = (e: Event) => setFirst({ q: (e as CustomEvent<string | undefined>).detail });
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFirst({});
      }
    };
    window.addEventListener(TERMINAL_OPEN, open);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(TERMINAL_OPEN, open);
      window.removeEventListener("keydown", key);
    };
  }, [first]);
  return first ? <TerminalIsland first={first.q} /> : null;
}
