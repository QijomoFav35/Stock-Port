// The site as Firefox on iPhone shows it, in our own small browser (edges/main.swift) that keeps scrolling. Takes pictures
// on the move and checks that nothing of the page shows above the top bar or under the menu.
//   UDID=<simulator> node firefox.mjs <app> <folder>
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const [app, out = "out"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sim = (...a) => execFileSync("xcrun", ["simctl", ...a], { stdio: "ignore", timeout: 120_000 });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const lines = [];
const check = (what, ok, more = "") => {
  if (!ok) bad++;
  lines.push(`${ok ? "PASS" : "FAIL"}  Firefox on iPhone: ${what}${more && ` (${more})`}`);
  console.log(lines.at(-1));
};

sim("install", process.env.UDID, app);
sim("launch", process.env.UDID, "lab.edges");
await pause(45_000); // loaded, and scrolling since a while
const seen = new Set();
for (let i = 1; i <= 6; i++) {
  console.log("picture", i, new Date().toISOString());
  const file = `${out}/firefox-${i}.png`;
  sim("io", process.env.UDID, "screenshot", file);
  const pic = PNG.sync.read(readFileSync(file));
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
  check(`nothing shows above the top bar, picture ${i}`, flat(4, 50, 4 * k, 40 * k));
  check(`nothing shows under the menu, picture ${i}`, flat(4, 130, pic.height - 56 * k, pic.height - 4 * k));
  let sum = 0;
  for (let y = Math.round(200 * k); y < 800 * k; y += 7) for (let x = 0; x < pic.width; x += 7) sum = (sum * 31 + pic.data[(y * pic.width + x) * 4]) % 1e9;
  seen.add(sum);
  await pause(1700);
}
check("the page was moving", seen.size >= 3, `${seen.size} different pictures of 6`);
writeFileSync(`${out}/result.txt`, `${lines.join("\n")}\n${bad ? `${bad} failed` : "all passed"}\n`);
process.exit(bad ? 1 : 0);
