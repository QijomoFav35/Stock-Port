"use client";
/**
 * Firefox and some other iPhone browsers end the page's window under the clock and above their address bar, but let the
 * page itself stick out on both sides. Our fixed bars can't: the phone cuts them off at the window. So the page showed
 * above the top bar and under the menu. These two strips are ordinary parts of the page, which do stick out, and they
 * travel with the scrolling, each half behind its bar so a late frame doesn't show. Tried on Apple's simulator with
 * Firefox's own layout (scripts/phone-lab/edges); env(), box shadows and taller bars all got cut off.
 * Safari colors its edges by itself, so nothing is added there.
 */
import { useEffect, useRef, useState } from "react";

const sticksOut = (ua: string) => /iPhone|iPod/.test(ua) && (/FxiOS|CriOS|EdgiOS|OPiOS|OPT\/|OPX\/|DuckDuckGo|YaBrowser|GSA\//.test(ua) || !/Safari\//.test(ua));

export default function EdgeStrips() {
  const [on, setOn] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => setOn(sticksOut(navigator.userAgent)), []);
  useEffect(() => {
    if (!on) return;
    const place = () => {
      if (top.current) top.current.style.transform = `translateY(${window.scrollY}px)`;
      if (end.current) end.current.style.transform = `translateY(${window.scrollY + window.innerHeight}px)`;
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [on]);
  if (!on) return null;
  return (
    <div className="edges" aria-hidden>
      <div ref={top} className="edge-top" />
      <div ref={end} className="edge-end" />
    </div>
  );
}
