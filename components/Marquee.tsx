"use client";
/**
 * Home marquee: two flat rows moving in opposite directions, edges faded.
 * - Both rows move at the same speed (PX_PER_SEC), whatever their length: each track's loop time is its width / speed.
 * - A pause/play button stops both rows for touch and keyboard users (WCAG 2.2.2 Pause, Stop, Hide).
 *   Mouse hover also pauses, and prefers-reduced-motion stops them in CSS.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

const PX_PER_SEC = 60;

export default function Marquee({ top, bottom, label }: { top: ReactNode[]; bottom: ReactNode[]; label: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);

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

  const track = (items: ReactNode[], hidden = false) => (
    <div className="mq-track" aria-hidden={hidden || undefined}>
      {items}
      {items}
    </div>
  );

  return (
    <div className={`mq-wrap${paused ? " mq-paused" : ""}`}>
      <div ref={root} className="mq" role="marquee" aria-label={label}>
        <div className="mq-band mq-a">
          {track(top)}
          {track(top, true)}
        </div>
        <div className="mq-band mq-b">
          {track(bottom)}
          {track(bottom, true)}
        </div>
      </div>
      <button
        type="button"
        className="mq-toggle"
        aria-pressed={paused}
        aria-label={paused ? "Play scrolling" : "Pause scrolling"}
        title={paused ? "Play" : "Pause"}
        onClick={() => setPaused((p) => !p)}
      >
        {paused ? (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <rect x="2.5" y="1.5" width="3" height="11" rx="1" fill="currentColor" />
            <rect x="8.5" y="1.5" width="3" height="11" rx="1" fill="currentColor" />
          </svg>
        )}
      </button>
    </div>
  );
}
