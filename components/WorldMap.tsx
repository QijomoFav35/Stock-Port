"use client";
/**
 * The picture behind the home page: a dotted map of the regions Stock Port serves (lib/worldDots.ts, built from the
 * site's own blocklist). It starts at the very top of the window, behind the header. The flat map drifts slowly, as the
 * Earth turns, sways a little and leans toward the mouse. Scrolling folds it into a globe.
 * Nothing blinks, flashes or flies: some visitors are photosensitive, so the dots keep one brightness.
 *
 * The flat map is drawn once and then only moved by the browser's compositor, so it costs no script and no repainting
 * while people read, tap and type. Dots are drawn one by one only while the page is scrolled and the globe shows.
 * A device that can't keep up rests the globe whenever the page is not being scrolled.
 * Decoration only: hidden from screen readers, stops off screen, and holds still for people who ask for less motion.
 */
import { useEffect, useRef } from "react";
import { WORLD_ROWS } from "@/lib/worldDots";

type Dot = { lon: number; lat: number };
const SHADES = 10;
/** One full turn of the flat map. */
const TURN_MS = 240_000;
/** The northernmost row sits just under the top of the window, behind the logo and the menu. */
const TOP = 12;
const PAD = 4;
const RAD = Math.PI / 180;
const BLUE = "60,138,255"; // light Base blue

function readDots(): Dot[] {
  const out: Dot[] = [];
  WORLD_ROWS.split(" ").forEach((row, r) => {
    const [n, hex] = row.split(":");
    const lat = 78 - r * 2;
    for (let i = 0; i < Number(n); i++) {
      if (!((parseInt(hex[i >> 2], 16) >> (3 - (i % 4))) & 1)) continue;
      out.push({ lon: -180 + ((i + 0.5) * 360) / Number(n), lat });
    }
  });
  return out;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const mod = (x: number, n: number) => ((x % n) + n) % n;

export default function WorldMap() {
  const wrap = useRef<HTMLDivElement>(null);
  const lean = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = wrap.current;
    const sheet = flat.current;
    const canvas = ball.current;
    const tilt = lean.current;
    const c = canvas?.getContext("2d");
    if (!box || !sheet || !canvas || !tilt || !c) return;
    const dots = readDots();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0;
    let h = 0;
    let mapW = 1;
    let r0 = 1.5;
    let raf = 0;
    let last = 0;
    let clock = 0; // milliseconds the globe has been turning; stands still while it rests, so it never jumps
    let cost = 0; // usual milliseconds of work per drawing, painting included
    let began = 0;
    const after = new MessageChannel(); // answers once the browser has finished painting the frame
    after.port1.onmessage = () => {
      cost += (Math.min(performance.now() - began, 100) - cost) * 0.1;
    };
    let seen = true;
    let globe = false; // the globe canvas is showing instead of the flat sheet
    let drift = 0; // where the flat map had got to, in degrees, when the page was scrolled
    let up = 0; // and its height at that moment
    let p = 0; // how far the map has folded, follows the scroll with a little lag
    let move: Animation[] = [];

    /** Draw the flat map once, wide enough that it can slide a full turn and start again unnoticed. */
    const size = () => {
      // Leaving the page shrinks the canvas to 0 x 0 for a moment. A map with no width never finishes drawing below.
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      mapW = Math.max(w * 1.06, h * 1.7);
      r0 = w < 720 ? 1.15 : 1.5;
      const wide = mapW + w;
      const tall = mapW * 0.4 + PAD * 2;
      const q = Math.min(dpr, 8000 / wide);
      sheet.width = Math.ceil(wide * q);
      sheet.height = Math.ceil(tall * q);
      sheet.style.width = `${wide}px`;
      sheet.style.height = `${tall}px`;
      const s = sheet.getContext("2d");
      if (!s) return;
      s.setTransform(q, 0, 0, q, 0, 0);
      const path = new Path2D();
      for (const d of dots) {
        const y = PAD + ((78 - d.lat) / 180) * mapW * 0.52;
        for (let x = ((d.lon + 180) / 360) * mapW; x < wide + r0; x += mapW) {
          path.moveTo(x + r0, y);
          path.arc(x, y, r0, 0, 6.2832);
        }
      }
      s.fillStyle = `rgba(${BLUE},0.34)`;
      s.fill(path);

      move.forEach((a) => a.cancel());
      move = [];
      const from = mod((mapW * (190 - drift)) / 360 - w / 2, mapW);
      sheet.style.transform = `translate3d(${-from}px,0,0)`;
      if (still.matches) return;
      const turn = sheet.animate([{ transform: `translate3d(${-mapW}px,0,0)` }, { transform: "translate3d(0,0,0)" }], { duration: TURN_MS, iterations: Infinity });
      turn.currentTime = TURN_MS * (1 - from / mapW);
      const sway = sheet.parentElement!.animate([{ transform: "translate3d(0,-4px,0)" }, { transform: "translate3d(0,5px,0)" }], { duration: 7000, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });
      move = [turn, sway];
    };
    const target = () => {
      const r = box.getBoundingClientRect();
      return clamp(-r.top / Math.max(1, r.height - h));
    };

    /** Swap the sheet for the globe canvas at exactly the place the sheet has reached, and back. */
    const show = (g: boolean) => {
      if (g === globe) return;
      globe = g;
      if (g) {
        move.forEach((a) => a.pause());
        const a = sheet.getBoundingClientRect();
        const b = canvas.getBoundingClientRect();
        drift = mod(190 - ((b.left - a.left + w / 2) * 360) / mapW, 360);
        up = a.top - b.top + PAD;
      } else {
        c.clearRect(0, 0, w, h);
        if (seen) move.forEach((a) => a.play());
      }
      sheet.style.visibility = g ? "hidden" : "visible";
    };

    /** A place on screen: flat map and globe blended by `k`. */
    const spot = (lon: number, lat: number, k: number, rot: number) => {
      const fx = w / 2 + ((lon - 10) / 360) * mapW;
      const fy = up + ((78 - lat) / 180) * mapW * 0.52;
      const R = Math.min(w * 0.44, h * 0.4);
      const a = (lon + rot) * RAD;
      const cl = Math.cos(lat * RAD);
      const gx = cl * Math.sin(a);
      const gz = cl * Math.cos(a);
      const tip = 0.32;
      const gy = Math.sin(lat * RAD) * Math.cos(tip) - gz * Math.sin(tip);
      const z = Math.sin(lat * RAD) * Math.sin(tip) + gz * Math.cos(tip);
      return { x: fx + (w / 2 + gx * R - fx) * k, y: fy + (h / 2 - gy * R - fy) * k, z: 1 + (z - 1) * k };
    };

    const draw = () => {
      const t = still.matches ? 4 : clock / 1000;
      c.clearRect(0, 0, w, h);
      const rot = -10 + (t * 4 + p * 150) * ease(clamp(p * 1.4));
      // Dots of nearly the same shade share one fill. One fill per dot kept phones busy while scrolling.
      const shades = Array.from({ length: SHADES + 1 }, () => new Path2D());
      for (const d of dots) {
        const lon = mod(d.lon + drift + 170, 360) - 170; // wraps at the far side of the map
        const k = ease(clamp(p * 2.8 - (Math.abs(lon - 10) / 200) * 0.7));
        const s = spot(lon, d.lat, k, rot);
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
      raf = 0;
      if (!seen || document.hidden) {
        last = 0;
        return;
      }
      const goal = target();
      if (goal < 0.001 && p < 0.002) {
        // Back at the top: hand over to the sheet and stop drawing.
        p = 0;
        last = 0;
        return show(false);
      }
      raf = requestAnimationFrame(frame);
      if (ms - last < 30) return; // about 30 frames a second is enough and saves battery
      const passed = last ? ms - last : 33;
      last = ms;
      clock += Math.min(passed, 66);
      p += (goal - p) * 0.12;
      show(true);
      began = performance.now();
      draw();
      after.port2.postMessage(0);
      if (cost > 14 && goal >= 0.001 && Math.abs(goal - p) < 0.002) {
        // Too much for this device: rest until the next scroll.
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
      }
    };
    /** Something changed: draw if the globe is needed. */
    const wake = () => {
      if (still.matches) {
        p = target();
        show(p > 0.001);
        if (globe) draw();
      } else if (!raf) raf = requestAnimationFrame(frame);
    };
    const point = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || still.matches || globe) return;
      tilt.style.transform = `translate3d(${((e.clientX / w - 0.5) * 16).toFixed(1)}px,${((e.clientY / h - 0.5) * 10).toFixed(1)}px,0)`;
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (!seen) move.forEach((a) => a.pause());
      else if (!globe) move.forEach((a) => a.play());
      wake();
    });
    const resize = () => {
      if (canvas.clientWidth === w && Math.abs(canvas.clientHeight - h) < 1) return;
      size();
      if (globe) {
        move.forEach((a) => a.pause());
        draw();
      }
      wake();
    };
    const ro = new ResizeObserver(resize);
    const change = () => {
      size();
      wake();
    };
    resize();
    io.observe(box);
    ro.observe(canvas);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("pointermove", point, { passive: true });
    still.addEventListener("change", change);
    return () => {
      cancelAnimationFrame(raf);
      after.port1.close();
      move.forEach((a) => a.cancel());
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("pointermove", point);
      still.removeEventListener("change", change);
    };
  }, []);

  return (
    <div ref={wrap} className="worldmap" aria-hidden="true">
      <div className="gridbg" />
      <div className="worldmap-view">
        <div ref={lean} className="worldmap-lean">
          <div>
            <canvas ref={flat} style={{ marginTop: TOP - PAD }} />
          </div>
        </div>
        <canvas ref={ball} className="worldmap-ball" />
      </div>
    </div>
  );
}
