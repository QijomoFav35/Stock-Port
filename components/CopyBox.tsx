"use client";
/** Text to copy, with a button that does it. */
import { useState } from "react";
import { useTr } from "@/components/LangProvider";

export default function CopyBox({ text, mono = true, main = false }: { text: string; mono?: boolean; /** The one to use first. */ main?: boolean }) {
  const tr = useTr();
  const [done, setDone] = useState(false);
  return (
    <div className="copybox">
      <pre className={mono ? "mono" : undefined}>{tr(text)}</pre>
      <button
        type="button"
        className={`btn btn-sm ${main ? "btn-blue" : "btn-ghost"}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          } catch {}
        }}
      >
        {done ? tr("Copied") : tr("Copy")}
      </button>
    </div>
  );
}
