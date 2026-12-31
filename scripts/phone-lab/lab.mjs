// Uses the site on a real phone system: Apple's iPhone simulator with Safari, or an Android emulator with Chrome. It
// taps, types and swipes like a person, films the screen and checks that nothing jumps.
//   node lab.mjs ios|android "<device name>" <folder>
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import { remote } from "webdriverio";

const [kind, device, out = "out"] = process.argv.slice(2);
const ios = kind === "ios";
const URL = process.env.LAB_URL ?? "http://localhost:8080";
mkdirSync(out, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const both = { "wdio:enforceWebDriverClassic": true };
const caps = ios
  ? {
      platformName: "iOS",
      browserName: "Safari",
      "appium:automationName": "XCUITest",
      "appium:udid": process.env.UDID,
      "appium:deviceName": device,
      "appium:nativeWebTap": true,
      "appium:connectHardwareKeyboard": false,
      "appium:safariInitialUrl": "about:blank",
      ...(process.env.WDA && { "appium:usePreinstalledWDA": true, "appium:prebuiltWDAPath": process.env.WDA }),
      "appium:wdaLaunchTimeout": 300_000,
      "appium:simulatorStartupTimeout": 600_000,
      "appium:webviewConnectTimeout": 60_000,
      "appium:newCommandTimeout": 1200,
    }
  : {
      platformName: "Android",
      browserName: "Chrome",
      "appium:automationName": "UiAutomator2",
      "appium:deviceName": device,
      "appium:nativeWebScreenshot": true,
      "appium:chromedriverAutodownload": true,
      "appium:adbExecTimeout": 180_000,
      "appium:uiautomator2ServerInstallTimeout": 180_000,
      "appium:newCommandTimeout": 1200,
      "goog:chromeOptions": { args: ["--disable-fre", "--no-first-run", "--no-default-browser-check"] },
    };

let bad = 0;
const lines = [];
const check = (what, ok, more = "") => {
  if (!ok) bad++;
  const l = `${ok ? "PASS" : "FAIL"}  ${device}: ${what}${more ? ` (${more})` : ""}`;
  lines.push(l);
  console.log(l);
};

console.log("starting", new Date().toISOString());
const b = await remote({ hostname: "127.0.0.1", port: 4723, logLevel: "error", connectionRetryTimeout: 900_000, connectionRetryCount: 1, capabilities: { ...caps, ...both } });

console.log("on the phone", new Date().toISOString());
let film;
const startFilm = (name) => {
  if (ios) return; // filming takes most of a free Mac: the phone then crawls
  film = spawn("adb", ["shell", "screenrecord", "--time-limit", "60", `/sdcard/${name}.mp4`]);
  film.label = name;
};
const stopFilm = async () => {
  if (ios) return;
  execFileSync("adb", ["shell", "pkill", "-INT", "screenrecord"], { stdio: "ignore" });
  await pause(2500);
  execFileSync("adb", ["pull", `/sdcard/${film.label}.mp4`, `${out}/${film.label}.mp4`], { stdio: "ignore" });
};
/** The whole screen, keyboard and browser bars included. */
const shot = (name) => {
  if (ios) execFileSync("xcrun", ["simctl", "io", process.env.UDID, "screenshot", `${out}/${name}.png`], { stdio: "ignore" });
  else writeFileSync(`${out}/${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1 << 27 }));
};

const look = (sel) =>
  b.execute((s) => {
    const box = (e) => {
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
    };
    const v = window.visualViewport;
    const m = document.querySelector(".mnav");
    return { inner: innerHeight, y: Math.round(scrollY), vTop: Math.round(v.offsetTop), vEnd: Math.round(v.offsetTop + v.height), field: box(document.querySelector(s)), tray: box(document.querySelector(".term-tray")), bar: box(document.querySelector(".topbar")), menu: m && getComputedStyle(m).visibility === "visible" ? box(m) : null, focus: document.activeElement?.tagName };
  }, sel);

/**
 * Where the field is on the glass. With the keyboard up Safari counts a pinned box from another starting point than the
 * page, so there the phone itself is asked, not the browser.
 */
const onGlass = async (s) => {
  if (!ios) return { ok: !!s.field && s.field.top >= s.vTop && s.field.bottom <= s.vEnd, say: `box ${s.field?.top} to ${s.field?.bottom}, view ${s.vTop} to ${s.vEnd}` };
  const web = await b.getContext();
  await b.switchContext("NATIVE_APP");
  try {
    const rect = async (e) => b.getElementRect(await e.elementId);
    const keys = await rect(await b.$("-ios class chain:**/XCUIElementTypeKeyboard"));
    const fields = [];
    for (const e of await b.$$("-ios class chain:**/XCUIElementTypeWebView/**/XCUIElementTypeTextField")) fields.push(await rect(e));
    const at = fields.map((r) => `${r.y} to ${r.y + r.height}`).join(", ") || "not found";
    return { ok: fields.some((r) => r.height > 0 && r.y >= 50 && r.y + r.height <= keys.y), say: `field ${at}, keyboard from ${keys.y}` };
  } finally {
    await b.switchContext(typeof web === "string" ? web : web.id);
  }
};

/** iPhone, with an empty box that has the cursor: where on the glass something blinks, in points. */
const blink = async () => {
  const web = await b.getContext();
  await b.switchContext("NATIVE_APP");
  let field;
  let wide;
  try {
    wide = (await b.getWindowSize()).width;
    for (const e of await b.$$("-ios class chain:**/XCUIElementTypeWebView/**/XCUIElementTypeTextField")) {
      const r = await b.getElementRect(await e.elementId);
      if (r.height > 0 && r.y >= 50) field ??= r;
    }
  } finally {
    await b.switchContext(typeof web === "string" ? web : web.id);
  }
  if (!field) return {};
  const pics = [];
  for (let i = 0; i < 7; i++) {
    shot(`2-cursor-${i}`);
    pics.push(PNG.sync.read(readFileSync(`${out}/2-cursor-${i}.png`)));
    await pause(170);
  }
  const k = pics[0].width / wide;
  const at = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  // Around the box only: the clock and the keyboard have a life of their own.
  for (let y = Math.max(0, Math.round((field.y - 45) * k)); y < (field.y + field.height + 25) * k; y++)
    for (let x = 0; x < (field.x + field.width) * k; x++) {
      const p = (y * pics[0].width + x) * 4;
      if (!pics.some((q) => [0, 1, 2].some((c) => Math.abs(q.data[p + c] - pics[0].data[p + c]) > 60))) continue;
      at.left = Math.min(at.left, x / k);
      at.right = Math.max(at.right, x / k);
      at.top = Math.min(at.top, y / k);
      at.bottom = Math.max(at.bottom, y / k);
    }
  return { field, at };
};

/** How often the page or a part of it moved on its own in `ms`. */
const jitter = async (sel, ms) => {
  await b.execute(
    (s, time) => {
      const j = (window.__jitter = { n: 0, far: 0 });
      let last = "";
      let from;
      const end = performance.now() + time;
      const step = () => {
        const e = document.querySelector(s);
        const v = window.visualViewport;
        const top = Math.round(e ? e.getBoundingClientRect().top - v.offsetTop : 0);
        const now = `${top} ${Math.round(scrollY)} ${Math.round(v.offsetTop)}`;
        if (last && now !== last) j.n++;
        last = now;
        from ??= top;
        j.far = Math.max(j.far, Math.abs(top - from));
        if (performance.now() < end) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    sel,
    ms,
  );
  await pause(ms + 300);
  return b.execute(() => window.__jitter);
};
const swipe = async (up) => {
  const { width, height } = await b.execute(() => ({ width: innerWidth, height: innerHeight }));
  const x = Math.round(width / 2);
  await b
    .action("pointer", { parameters: { pointerType: "touch" } })
    .move({ x, y: Math.round(height * (up ? 0.75 : 0.35)) })
    .down()
    .pause(60)
    .move({ x, y: Math.round(height * (up ? 0.25 : 0.8)), duration: 350 })
    .up()
    .perform();
};
const step = async (name, f) => {
  console.log(name, new Date().toISOString());
  try {
    await f();
  } catch (e) {
    check(name, false, String(e.message).split("\n")[0].slice(0, 200));
    try {
      shot(`error-${name.replace(/\W+/g, "-")}`);
    } catch {}
  }
};

try {
  await b.setTimeout({ script: 60_000, pageLoad: 180_000 });
  const FIELD = ".term-pill input";
  await step("home box", async () => {
    await b.url(URL);
    await b.$(FIELD).waitForDisplayed({ timeout: 90_000 });
    await pause(5000);
    shot("1-home");
    startFilm("home-box");
    await pause(1500);
    await b.$(FIELD).click();
    await pause(2500);
    const j = await jitter(FIELD, 4000);
    shot("2-box-open");
    const s = await look(FIELD);
    console.log(JSON.stringify(s));
    if (ios) {
      const { field: f, at } = await blink();
      const ok = !!f && at.top >= f.y - 4 && at.bottom <= f.y + f.height + 4 && at.left >= f.x - 3 && at.right - at.left < 12;
      check("the cursor blinks inside the box", ok, f ? `cursor ${[at.left, at.top, at.right, at.bottom].map((n) => Math.round(n))}, box ${[f.x, f.y, f.x + f.width, f.y + f.height].map((n) => Math.round(n))}` : "box not found");
    }
    check("the keyboard is up", s.vEnd - s.vTop < s.inner - 120 || (await b.isKeyboardShown().catch(() => false)));
    check("the page stands still", j.n <= 2 && j.far <= 4, `moved ${j.n} times, up to ${j.far}px, in 4 seconds`);
    const g = await onGlass(s);
    check("the box is in view", g.ok, g.say);
    check("the suggestions end above the keyboard", !!s.tray && s.tray.bottom <= s.vEnd, `end at ${s.tray?.bottom}`);
    check("the menu is out of the way", !s.menu);
    await b.$(FIELD).addValue("amd");
    await pause(2000);
    shot("3-typed");
    const t = await look(FIELD);
    const h = await onGlass(t);
    check("the box is in view while typing", h.ok, h.say);
    await b.execute(() => {
      window.__f = [];
      for (const n of ["focusin", "focusout"]) document.addEventListener(n, (e) => window.__f.push(`${n} ${e.target.tagName}`), true);
      window.__f.push(`had ${document.activeElement.tagName}`);
      document.activeElement.blur();
      window.__f.push(`has ${document.activeElement.tagName}`);
    });
    for (let i = 0; i < 10; i++) {
      await pause(1500); // a free Mac can be very slow
      if ((await look(FIELD)).menu) break;
    }
    console.log(JSON.stringify(await b.execute(() => window.__f)));
    shot("4-after");
    await stopFilm();
    const u = await look(FIELD);
    check("the menu is back at the bottom", !!u.menu && Math.abs(u.menu.bottom - u.inner) <= 2, `menu ends at ${u.menu?.bottom} of ${u.inner}`);
  });
  await step("scrolling", async () => {
    await b.url(`${URL}/markets`);
    await pause(5000);
    startFilm("scroll");
    await pause(1500);
    for (const [i, up] of [true, true, true, false, false, true].entries()) {
      await swipe(up);
      shot(`5-scroll-${i}`);
      await pause(1200);
      const s = await look(".mnav");
      check(`the menu stays at the bottom, swipe ${i + 1}`, !!s.menu && Math.abs(s.menu.bottom - s.inner) <= 2, `menu ends at ${s.menu?.bottom} of ${s.inner}, page at ${s.y}`);
    }
    await stopFilm();
  });
  await step("swap amount", async () => {
    const amount = 'section[aria-label="Swap and bridge"] input';
    await b.url(`${URL}/swap`);
    await b.$(amount).waitForDisplayed({ timeout: 90_000 });
    await pause(4000);
    startFilm("swap");
    await pause(1500);
    await b.$(amount).click();
    await pause(2500);
    const j = await jitter(amount, 2500);
    shot("6-swap");
    const s = await look(amount);
    check("Swap: the page stands still", j.n <= 2, `moved ${j.n} times`);
    const g = await onGlass(s);
    check("Swap: the amount is in view", g.ok, g.say);
    check("Swap: the menu is out of the way", !s.menu);
    await stopFilm();
  });
  if (ios && process.env.EDGES)
    await step("Firefox layout", async () => {
      const sim = (...a) => execFileSync("xcrun", ["simctl", ...a], { stdio: "ignore" });
      sim("install", process.env.UDID, process.env.EDGES);
      sim("launch", process.env.UDID, "lab.edges");
      await pause(30_000); // it scrolls by now
      for (let i = 0; i < 6; i++) {
        shot(`7-firefox-${i}`);
        const pic = PNG.sync.read(readFileSync(`${out}/7-firefox-${i}.png`));
        const k = pic.width / 430;
        /** One flat color, so nothing of the page shows. */
        const flat = (x0, x1, y0, y1) => {
          const lo = [255, 255, 255];
          const hi = [0, 0, 0];
          for (let y = Math.round(y0); y < y1; y++)
            for (let x = Math.round(x0 * k); x < x1 * k; x++)
              for (let c = 0; c < 3; c++) {
                const v = pic.data[(y * pic.width + x) * 4 + c];
                lo[c] = Math.min(lo[c], v);
                hi[c] = Math.max(hi[c], v);
              }
          return hi.every((h, c) => h - lo[c] <= 6);
        };
        // Left of the clock, and beside the line at the bottom of the screen.
        check(`Firefox layout: nothing shows above the top bar, picture ${i + 1}`, flat(4, 50, 4 * k, 36 * k));
        check(`Firefox layout: nothing shows under the menu, picture ${i + 1}`, flat(8, 130, pic.height - 56 * k, pic.height - 4 * k));
        await pause(2300);
      }
    });
} finally {
  await b.deleteSession().catch(() => {});
  writeFileSync(`${out}/result.txt`, `${lines.join("\n")}\n${bad ? `${bad} failed` : "all passed"}\n`);
}
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
