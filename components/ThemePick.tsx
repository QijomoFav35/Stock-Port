"use client";
/** Day or night, under the language in the footer. */
import type { Theme } from "@/lib/theme";
import { setTheme, useTheme } from "@/lib/useTheme";
import { useTr } from "@/components/LangProvider";

const ICON: Record<Theme, string> = {
  day: "M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m11.4 0 1.4 1.4M4.9 4.9l1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  night: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z",
};

export default function ThemePick({ first }: { first: Theme }) {
  const tr = useTr();
  const theme = useTheme(first);
  return (
    <div role="group" aria-label={tr("Theme")} className="theme-pick">
      {(["day", "night"] as const).map((t) => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => theme !== t && setTheme(t)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICON[t]} />
          </svg>
          {tr(t === "day" ? "Day" : "Night")}
        </button>
      ))}
    </div>
  );
}
