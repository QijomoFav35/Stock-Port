/** Every translation keeps the changing parts of its English text ({0}, {pct}). Lists texts that still show in English. */
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";

const LANGS = ["es", "pt", "zh", "fr", "tr"];
const parts = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
const code = execSync("git ls-files app components lib/i18n.ts", { encoding: "utf8" }).trim().split("\n").filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
const used = new Set([...code.matchAll(/\btr(?:\.rich)?\(("(?:[^"\\]|\\.)*")/g), ...code.matchAll(/^ {2}"[a-zA-Z0-9.]+": ("(?:[^"\\]|\\.)*"),$/gm)].map((m) => JSON.parse(m[1])));
if (readdirSync("lib/lang").length !== LANGS.length) throw new Error("lib/lang and this list differ");

let fails = 0;
const missing = new Map();
for (const lang of LANGS) {
  const phrases = JSON.parse(readFileSync(`lib/lang/${lang}.json`, "utf8"));
  for (const [en, to] of Object.entries(phrases)) {
    if (!to.trim() || parts(en) !== parts(to)) {
      fails++;
      console.log("FAIL", lang, en, "→", to);
    }
  }
  for (const u of used) if (!(u in phrases)) missing.set(u, [...(missing.get(u) ?? []), lang]);
}
const nowhere = [...missing].filter(([, l]) => l.length === LANGS.length).map(([u]) => u);
console.log(`${nowhere.length} texts are the same in every language: ${nowhere.join(" · ")}`);
console.log(`${fails} failed`);
process.exit(fails ? 1 : 0);
