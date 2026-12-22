"use client";
/**
 * The moving picture behind the home page: a dotted map of the regions Stock Port serves (lib/worldDots.ts, built from
 * the site's own blocklist). Light runs across it and lines run between places. Scrolling folds the flat map into
 * a turning globe. Decoration only: no text, hidden from screen readers, stops when it is off
 * screen or the tab is hidden, and holds still for people who ask for less motion.
 */
import { useEffect, useRef } from "react";
import { WORLD_ROWS } from "@/lib/worldDots";

type Dot = { lon: number; lat: number; x: number; y: number; z: number; delay: number };
const RAD = Math.PI / 180;
const BLUE = "60,138,255"; // light Base blue
const DEEP = "0,0,255";

/** Where the lines start and end: [lon, lat], all inside served regions. */
const PLACES: [number, number][] = [
  [3.4, 6.5], [-46.6, -23.5], [103.8, 1.35], [139.7, 35.7], [36.8, -1.3], [2.35, 48.9], [72.9, 19.1], [151.2, -33.9],
  [-99.1, 19.4], [18.4, -33.9], [29, 41], [-79.4, 43.7], [55.3, 25.2], [-58.4, -34.6],
];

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
    let p = 0; // how far the map has folded, follows the scroll with a little lag

    const size = () => {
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
    const spot = (lon: number, lat: number, k: number, rot: number, lift = 0) => {
      const mapW = Math.max(w * 1.04, h * 1.35);
      const fx = w / 2 + ((lon - 10) / 360) * mapW;
      const fy = h * 0.5 - ((lat - 14) / 180) * mapW * 0.52 - lift * mapW * 0.09;
      const R = Math.min(w * 0.44, h * 0.4) * (1 + lift * 0.16);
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

      // Light sweeping west to east, one front every 9 seconds.
      const front = ((t / 9) % 1) * 460 - 230;
      for (const d of dots) {
        const k = ease(clamp(p * 2.8 - d.delay * 0.7));
        const s = spot(d.lon, d.lat, k, rot);
        if (s.x < -4 || s.x > w + 4 || s.y < -4 || s.y > h + 4) continue;
        const near = Math.max(0, 1 - Math.abs(d.lon + d.lat * 0.5 - front) / 26);
        const face = s.z > 0 ? 0.35 + 0.65 * s.z : 0.1;
        const twinkle = 0.05 * Math.sin(t * 1.7 + d.lon * 0.9 + d.lat * 1.3);
        const alpha = (0.26 + twinkle + near * 0.42) * face;
        const r = r0 * (1 + near * 0.5);
        c.fillStyle = `rgba(${BLUE},${alpha.toFixed(3)})`;
        c.beginPath();
        c.arc(s.x, s.y, r, 0, 6.2832);
        c.fill();
      }

      const all = ease(clamp(p * 2.8 - 0.35));
      // Rings opening at each place.
      PLACES.forEach(([lon, lat], i) => {
        const s = spot(lon, lat, all, rot);
        if (s.z <= 0.05) return;
        const q = (t * 0.45 + i * 0.37) % 1;
        c.strokeStyle = `rgba(${DEEP},${(0.28 * (1 - q)).toFixed(3)})`;
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(s.x, s.y, 2 + q * 14, 0, 6.2832);
        c.stroke();
        c.fillStyle = `rgba(${DEEP},0.45)`;
        c.beginPath();
        c.arc(s.x, s.y, 2, 0, 6.2832);
        c.fill();
      });

      // Lines between places, each drawing the last part of its path.
      for (let i = 0; i < 6; i++) {
        const time = t / 5 + i * 0.29;
        const leg = Math.floor(time);
        const q = time - leg;
        const a = PLACES[(leg * 5 + i * 3) % PLACES.length];
        const b = PLACES[(leg * 5 + i * 3 + 4 + (i % 3)) % PLACES.length];
        const at = (u: number) => spot(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, all, rot, Math.sin(u * Math.PI));
        const head = ease(clamp(q * 1.25));
        const fade = q > 0.8 ? (1 - q) / 0.2 : 1;
        const n = 22;
        let prev = at(Math.max(0, head - 0.34));
        for (let j = 1; j <= n; j++) {
          const now = at(Math.max(0, head - 0.34 + (0.34 * j) / n));
          if (now.z > 0 && prev.z > 0) {
            c.strokeStyle = `rgba(${DEEP},${(0.4 * (j / n) * fade).toFixed(3)})`;
            c.lineWidth = 1.4;
            c.beginPath();
            c.moveTo(prev.x, prev.y);
            c.lineTo(now.x, now.y);
            c.stroke();
          }
          prev = now;
        }
      }

    };

    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (ms - last < 30) return; // about 30 frames a second is enough and saves battery
      last = ms;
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
