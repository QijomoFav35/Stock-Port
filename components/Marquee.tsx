"use client";
/**
 * Home marquee: two flat rows moving in opposite directions, edges faded.
 * - Both rows move at the same speed (PX_PER_SEC), whatever their length: each track's loop time is its width / speed.
 * - Mouse hover and keyboard focus pause both rows; prefers-reduced-motion stops them in CSS.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { useTr } from "@/components/LangProvider";

const PX_PER_SEC = 60;

export default function Marquee({ top, repeat, bottom, label }: { top: ReactNode[]; /** The same row for the copies that fill the screen. */ repeat: ReactNode[]; bottom: ReactNode[]; label: string }) {
  const tr = useTr();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const tracks = [...el.querySelectorAll<HTMLElement>(".mq-track")];
    const fit = () => {
      for (const t of tracks) if (t.offsetWidth > 0) t.style.animationDuration = `${t.offsetWidth / PX_PER_SEC}s`;
    };
    fit();
    // Widths change when fonts and logos load and when the window resizes.
    const ro = new ResizeObserver(fit);
    tracks.forEach((t) => ro.observe(t));
    return () => ro.disconnect();
  }, []);

  const track = (items: ReactNode[], copy: ReactNode[], hidden = false) => (
    <div className="mq-track" aria-hidden={hidden || undefined}>
      {hidden ? copy : items}
      <div aria-hidden style={{ display: "contents" }}>
        {copy}
      </div>
    </div>
  );

  return (
    <div className="mq-wrap">
      <div ref={root} className="mq" role="marquee" aria-label={tr(label)}>
        <div className="mq-band mq-a">
          {track(top, repeat)}
          {track(top, repeat, true)}
        </div>
        <div className="mq-band mq-b">
          {track(bottom, bottom)}
          {track(bottom, bottom, true)}
        </div>
      </div>
    </div>
  );
}
