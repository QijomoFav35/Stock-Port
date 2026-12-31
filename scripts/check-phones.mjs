// Opens the site on iPhone and Android models with the keyboard up, and checks that people see what they type.
// Safari's engine stands in for iPhones, Chrome for Android. The keyboard is a stand-in too: a browser on a computer has
// none, so the three ways phones make room for it are played back here. A real phone is still worth a look.
//   npm i --no-save playwright && npx playwright install webkit chromium
//   npm run check-phones -- http://localhost:3000 [folder for pictures]
let pw;
try {
  pw = await import(process.env.PLAYWRIGHT ?? "playwright");
} catch {
  console.log("Needs Playwright: npm i --no-save playwright && npx playwright install webkit chromium");
  process.exit(1);
}
const { webkit, chromium, devices } = pw.default ?? pw;
const [url = "http://localhost:3000", out] = process.argv.slice(2);

// over: the page stays and the view moves over it (iPhone). view: only the view gets shorter (Chrome on Android).
// page: the page itself gets shorter (other Android browsers, and how Safari 26 places fixed bars).
const PHONES = [
  ["iPhone SE", webkit, "iPhone SE (3rd gen)", "over"],
  ["iPhone 15", webkit, "iPhone 15", "over"],
  ["iPhone 15, fixed bars above the keyboard", webkit, "iPhone 15", "page"],
  ["iPhone 15 Pro Max", webkit, "iPhone 15 Pro Max", "over"],
  ["Pixel 7", chromium, "Pixel 7", "view"],
  ["Galaxy S9+", chromium, "Galaxy S9+", "view"],
  ["Galaxy S9+, page resized", chromium, "Galaxy S9+", "page"],
];
/** A visualViewport that a test can shorten. */
const shim = () => {
  const t = new EventTarget();
  let cut = 0;
  let pan = 0;
  const get = (k, f) => Object.defineProperty(t, k, { get: f });
  get("width", () => document.documentElement.clientWidth || innerWidth);
  get("height", () => innerHeight - cut);
  get("offsetTop", () => pan);
  get("offsetLeft", () => 0);
  get("pageTop", () => scrollY + pan);
  get("scale", () => 1);
  Object.defineProperty(window, "visualViewport", { get: () => t, configurable: true });
  // As in a real browser: a new page size is a new view size.
  addEventListener("resize", () => t.dispatchEvent(new Event("resize")));
  // Seen in a recording of an iPhone 15 Pro Max: with the keyboard up it puts the page back to where it was when the
  // field was tapped, each time a script scrolls it, and says so with a scroll event. Code that answers that event by
  // scrolling again shakes the page without end.
  let pushy = false;
  let own = 0;
  addEventListener("pointerdown", () => (own = scrollY), true);
  const by = window.scrollBy.bind(window);
  const back = () =>
    setTimeout(() => {
      if (!pushy || !cut || Math.abs(scrollY - own) < 1) return;
      by({ top: own - scrollY, behavior: "instant" });
      setTimeout(() => t.dispatchEvent(new Event("scroll")), 40); // a frame or two later, as on the phone
    }, 40);
  window.scrollBy = (...x) => {
    by(...x);
    back();
  };
  window.__keys = (h, over) => {
    pushy = !!over;
    back();
    cut = h;
    const r = document.activeElement?.getBoundingClientRect();
    // An iPhone moves the view until the field is in it.
    pan = h && over && r ? Math.min(h, Math.max(0, r.bottom + 24 - (innerHeight - h))) : 0;
    t.dispatchEvent(new Event("resize"));
    if (pan) t.dispatchEvent(new Event("scroll"));
  };
};
const look = (sel) => {
  const box = (e) => e && (({ top, bottom, height }) => ({ top, bottom, height }))(e.getBoundingClientRect());
  const vv = window.visualViewport;
  const menu = document.querySelector(".mnav");
  return { top: vv.offsetTop, end: vv.offsetTop + vv.height, field: box(document.querySelector(sel)), tray: box(document.querySelector(".term-tray")), bar: box(document.querySelector(".topbar")), menu: !!menu && getComputedStyle(menu).visibility === "visible" && getComputedStyle(menu).display !== "none", wide: document.documentElement.scrollWidth - innerWidth };
};

let bad = 0;
for (const [name, engine, device, kind] of PHONES) {
  const browser = await engine.launch();
  const ctx = await browser.newContext({ ...devices[device], colorScheme: "dark" });
  await ctx.route("**/*privy.io/**", (r) => r.abort());
  // Safari's engine turns a local http address into https when the page asks for it. Only here, that request is dropped.
  if (url.startsWith("http:"))
    await ctx.route((u) => u.href.startsWith(url) && !/\.\w+$|^\/(api|_next)\//.test(u.pathname), async (r) => {
      if (r.request().resourceType() !== "document") return r.continue();
      const x = await r.fetch();
      const headers = { ...x.headers() };
      headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(/;?\s*upgrade-insecure-requests/, "");
      await r.fulfill({ response: x, headers });
    });
  await ctx.addInitScript(shim);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const size = page.viewportSize();
  const keys = Math.round(size.height * 0.45);
  const up = async () => {
    if (kind === "page") await page.setViewportSize({ width: size.width, height: size.height - keys });
    else await page.evaluate(([h, over]) => window.__keys(h, over), [keys, kind === "over"]);
    await page.waitForTimeout(500);
  };
  const down = async () => {
    if (kind === "page") await page.setViewportSize(size);
    else await page.evaluate(() => window.__keys(0));
    await page.waitForTimeout(600);
  };
  const check = (what, ok, more = "") => {
    if (!ok) bad++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${what}${ok ? "" : ` ${more}`}`);
  };
  const shot = async (n) => {
    if (!out) return;
    await page.evaluate((h) => {
      const d = document.createElement("div");
      d.id = "__kb";
      d.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${h}px;background:#3a3a3c;z-index:99999;color:#fff;display:grid;place-items:center;font:600 16px system-ui`;
      d.textContent = "keyboard";
      if (h) document.body.append(d);
    }, kind === "page" ? 0 : keys);
    await page.screenshot({ path: `${out}/${name.replace(/\W+/g, "-")}-${n}.png` });
    await page.evaluate(() => document.getElementById("__kb")?.remove());
  };

  // The box on the home page.
  const field = ".term-pill input";
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(3000);
  check("the menu shows at rest", (await page.evaluate(look, field)).menu);
  // Where the box is when it gets the cursor, and where it ends up. An iPhone draws the cursor at the first place.
  await page.evaluate((sel) => document.addEventListener("focusin", (e) => e.target.matches(sel) && (window.__at ??= e.target.getBoundingClientRect().toJSON()), true), field);
  await page.tap(field);
  await page.waitForTimeout(100);
  await up();
  const [first, last] = await page.evaluate((sel) => [window.__at, document.querySelector(sel).getBoundingClientRect().toJSON()], field);
  const cur = await page.evaluate((sel) => { const i = document.querySelector(sel).getBoundingClientRect(), c = document.querySelector(".term-cursor")?.getBoundingClientRect(); return c && { ok: c.left >= i.left - 1 && c.right <= i.right && Math.abs((c.top + c.bottom) / 2 - (i.top + i.bottom) / 2) < 2, hidden: /rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(document.querySelector(sel)).caretColor) }; }, field);
  check("our own cursor is inside the box and the phone's is hidden", !!cur?.ok && cur.hidden, JSON.stringify(cur));
  check("the box doesn't move under the cursor", !!first && Math.abs(first.top - last.top) < 1 && Math.abs(first.left - last.left) < 1, `${first?.left},${first?.top} to ${last.left},${last.top}`);
  // Nothing may move by itself once the keyboard is up.
  const moves = await page.evaluate(async (sel) => {
    await new Promise((r) => setTimeout(r, 900));
    const el = document.querySelector(sel);
    const tray = () => document.querySelector(".term-tray")?.getBoundingClientRect().height ?? 0;
    let n = 0;
    let last = `${el.getBoundingClientRect().top} ${tray()}`;
    for (const end = performance.now() + 2000; performance.now() < end; ) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = `${el.getBoundingClientRect().top} ${tray()}`;
      if (now !== last) n++;
      last = now;
    }
    return n;
  }, field);
  check("the page stands still", moves === 0, `moved ${moves} times in 2 seconds`);
  let s = await page.evaluate(look, field);
  const seen = () => s.field.top >= Math.max(s.top, s.bar.bottom) - 1 && s.field.bottom <= s.end;
  check("the box is in view above the keyboard", seen(), JSON.stringify(s));
  check("the suggestions end above the keyboard", s.tray && s.tray.bottom <= s.end && s.tray.height > 100, JSON.stringify(s));
  check("the menu is out of the way", !s.menu);
  check("nothing runs off the side", s.wide <= 0, String(s.wide));
  const lines = await page.locator(".term-tray button").allInnerTexts();
  const acts = lines.filter((x) => /^(buy|trade|open a long)/i.test(x)).length;
  check("five lines, news and actions mixed", lines.length === 5 && acts >= 1 && acts <= 3 && !/^(buy|trade|open)/i.test(lines[0]), lines.join(" | "));
  if (out) console.log(`      ${lines.join(" | ")}`);
  await shot("open");
  await page.locator(field).pressSequentially("amd", { delay: 40 });
  await page.waitForTimeout(900);
  s = await page.evaluate(look, field);
  check("still in view while typing", seen() && (!s.tray || s.tray.bottom <= s.end), JSON.stringify(s));
  await shot("typed");
  await page.evaluate(() => document.activeElement.blur());
  await down();
  s = await page.evaluate(look, field);
  check("the menu is back afterwards", s.menu && !s.tray);

  // An amount on the swap card.
  await page.goto(`${url}/swap`, { waitUntil: "load" });
  await page.waitForTimeout(3500);
  const amount = 'section[aria-label="Swap and bridge"] input';
  if (await page.locator(amount).count()) {
    await page.locator(amount).first().tap();
    await page.waitForTimeout(100);
    await up();
    check("Swap: the menu is out of the way", !(await page.evaluate(look, amount)).menu);
    await shot("swap");
    if (kind !== "over") {
      // Android's back button: the keyboard goes, the cursor stays.
      await down();
      check("Swap: the menu is back after the back button", (await page.evaluate(look, amount)).menu);
    }
  } else check("Swap: found the amount field", false);
  check("no errors on the page", !errors.length, errors.join(" | ").slice(0, 200));
  await browser.close();
}
// Firefox on iPhone lets the page stick out above the top bar and under the menu. Two strips cover that, and only there.
for (const [name, agent] of [["Firefox on iPhone", "FxiOS/145.0"], ["Safari on iPhone", ""]]) {
  const browser = await webkit.launch();
  const d = devices["iPhone 15 Pro Max"];
  const ctx = await browser.newContext({ ...d, colorScheme: "dark", userAgent: agent ? d.userAgent.replace(/Version\/\S+/, agent) : d.userAgent });
  if (url.startsWith("http:"))
    await ctx.route((u) => u.href.startsWith(url), async (r) => {
      if (r.request().resourceType() !== "document") return r.continue();
      const x = await r.fetch();
      const headers = { ...x.headers() };
      headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(/;?\s*upgrade-insecure-requests/, "");
      await r.fulfill({ response: x, headers });
    });
  const page = await ctx.newPage();
  for (const path of ["/", "/markets"]) {
    await page.goto(url + path, { waitUntil: "load" });
    await page.waitForTimeout(2500);
    const long = await page.evaluate(() => document.documentElement.scrollHeight);
    for (const y of [900, long]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(400);
      const s = await page.evaluate(() => {
        const r = (q) => document.querySelector(q)?.getBoundingClientRect().toJSON();
        return { top: r(".edge-top"), end: r(".edge-end"), bar: r(".topbar"), menu: r(".mnav"), high: innerHeight, long: document.documentElement.scrollHeight };
      });
      const ok = agent ? s.top.top <= -160 && s.top.bottom >= 1 && s.top.bottom < s.bar.bottom && s.end.top > s.menu.top && s.end.top <= s.high && s.end.bottom >= s.high + 160 && Math.abs(s.long - long) < 2 : !s.top && !s.end;
      if (!ok) bad++;
      console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${path} at ${y}, ${agent ? "both edges are covered and the page isn't longer" : "nothing is added"}${ok ? "" : ` ${JSON.stringify(s)}`}`);
    }
  }
  await browser.close();
}
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
