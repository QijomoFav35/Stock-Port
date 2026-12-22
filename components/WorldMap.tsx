"use client";
/**
 * The picture behind the home page: a dotted map of the regions Stock Port serves (lib/worldDots.ts, built from the
 * site's own blocklist). Scrolling folds the flat map into a globe that turns slowly. Nothing blinks, flashes or flies:
 * some visitors are photosensitive, so the dots keep one brightness. Decoration only: hidden from screen readers, stops
 * when it is off screen or the tab is hidden, and holds still for people who ask for less motion.
 */
import { useEffect, useRef } from "react";
import { WORLD_ROWS } from "@/lib/worldDots";

type Dot = { lon: number; lat: number; x: number; y: number; z: number; delay: number };
const SHADES = 10;
const RAD = Math.PI / 180;
const BLUE = "60,138,255"; // light Base blue

function readDots(): Dot[] {
  const out: Dot[] = [];
  WORLD_ROWS.split(" ").forEach((row, r) => {
    const [n, hex] = row.split(":");
    const lat = 78 - r * 2;
    for (let i = 0; i < Number(n); i++) {
      if (!((parseInt(hex[i >> 2], 16) >> (3 - (i % 4))) & 1)) continue;
      const lon = -180 + ((i + 0.5) * 360) / Number(n);
      out.push({ lon, lat, x: 0, y: 0, z: 1, delay: Math.abs(lon - 10) / 200 });
    }
  });
  return out;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export default function WorldMap() {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = wrap.current;
    const canvas = cv.current;
    const c = canvas?.getContext("2d");
    if (!box || !canvas || !c) return;
    const dots = readDots();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0;
    let h = 0;
    let raf = 0;
    let seen = true;
    let last = 0;
    let flat = false;
    let p = 0; // how far the map has folded, follows the scroll with a little lag

    const size = () => {
      flat = false;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const target = () => {
      const r = box.getBoundingClientRect();
      return clamp(-r.top / Math.max(1, r.height - h));
    };

    /** A place on screen: flat map and globe blended by `k`. */
    const spot = (lon: number, lat: number, k: number, rot: number) => {
      const mapW = Math.max(w * 1.04, h * 1.35);
      const fx = w / 2 + ((lon - 10) / 360) * mapW;
      const fy = h * 0.5 - ((lat - 14) / 180) * mapW * 0.52;
      const R = Math.min(w * 0.44, h * 0.4);
      const a = (lon + rot) * RAD;
      const cl = Math.cos(lat * RAD);
      const gx = cl * Math.sin(a);
      const gz = cl * Math.cos(a);
      const tilt = 0.32;
      const gy = Math.sin(lat * RAD) * Math.cos(tilt) - gz * Math.sin(tilt);
      const z = Math.sin(lat * RAD) * Math.sin(tilt) + gz * Math.cos(tilt);
      return { x: fx + (w / 2 + gx * R - fx) * k, y: fy + (h / 2 - gy * R - fy) * k, z: 1 + (z - 1) * k };
    };

    const draw = (ms: number) => {
      const t = still.matches ? 4 : ms / 1000;
      const goal = target();
      p = still.matches ? goal : p + (goal - p) * 0.12;
      c.clearRect(0, 0, w, h);
      const rot = -10 + (t * 4 + p * 150) * ease(clamp(p * 1.4));
      const r0 = w < 720 ? 1.15 : 1.5;

      // Dots of nearly the same shade share one fill. One fill per dot kept phones busy while scrolling.
      const shades = Array.from({ length: SHADES + 1 }, () => new Path2D());
      for (const d of dots) {
        const k = ease(clamp(p * 2.8 - d.delay * 0.7));
        const s = spot(d.lon, d.lat, k, rot);
        if (s.x < -4 || s.x > w + 4 || s.y < -4 || s.y > h + 4) continue;
        const face = s.z > 0 ? 0.35 + 0.65 * s.z : 0.1;
        const path = shades[Math.round(face * SHADES)];
        path.moveTo(s.x + r0, s.y);
        path.arc(s.x, s.y, r0, 0, 6.2832);
      }
      shades.forEach((path, i) => {
        c.fillStyle = `rgba(${BLUE},${((0.34 * i) / SHADES).toFixed(3)})`;
        c.fill(path);
      });
    };

    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (ms - last < 30) return; // about 30 frames a second is enough and saves battery
      last = ms;
      if (p < 0.001 && target() < 0.001) {
        if (flat) return; // the flat map doesn't move, so there is nothing to redraw
        flat = true;
      } else flat = false;
      draw(ms);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (still.matches) draw(0);
      else if (seen && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const scroll = () => still.matches && seen && draw(0);
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      run();
    });
    const ro = new ResizeObserver(() => {
      size();
      draw(last);
    });
    size();
    io.observe(box);
    ro.observe(canvas);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("scroll", scroll, { passive: true });
    still.addEventListener("change", run);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("scroll", scroll);
      still.removeEventListener("change", run);
    };
  }, []);

  return (
    <div ref={wrap} className="worldmap" aria-hidden="true">
      <div className="gridbg" />
      <canvas ref={cv} />
    </div>
  );
}
