// The lines in the home page's box: each order must be one the chat can read, and each stock and basket must get its
// turn. Run: npm run check-ideas
import { readFileSync } from "node:fs";
import { BASKETS, UNIVERSE } from "../lib/baskets.ts";
import { readOrder } from "../lib/orderText.ts";
import { BUYS, TURNS, ideas } from "../lib/promptIdeas.ts";

let bad = 0;
const fail = (t) => (bad++, console.log("FAIL ", t));
const seen = new Set();
const texts = new Set();
for (const cases of [[...UNIVERSE], ["NVDAc", "NFLXc"], []])
  for (const perps of [true, false])
    for (let n = 0; n < TURNS; n++) {
      const list = ideas(n, cases, perps);
      if (list.length < 5) fail(`turn ${n}: only ${list.length} lines`);
      for (const x of list) {
        seen.add(x.name);
        texts.add(x.text.replace(/^Buy \$\d+ of .*/, "Buy {0} of {1}"));
        if (!x.ask === !x.href) fail(`${x.text}: needs a page or an order`);
        if (x.ask && readOrder(x.ask)?.kind !== "buy") fail(`the chat can't read "${x.ask}"`);
        if (x.perps && !perps) fail(`${x.text}: perps where they are off`);
        if (/bear case|both sides|talk yourself/.test(x.text) && !cases.includes(x.name)) fail(`${x.name} has no case to read`);
      }
    }
for (const b of BUYS) if (readOrder(b)?.kind !== "buy") fail(`the chat can't read "${b}"`);
for (const name of [...UNIVERSE, ...BASKETS.filter((b) => b.id !== "big7").map((b) => b.name)]) if (!seen.has(name)) fail(`${name} never has a turn`);
for (const l of ["es", "pt", "zh", "fr", "tr"]) {
  const phrases = JSON.parse(readFileSync(new URL(`../lib/lang/${l}.json`, import.meta.url), "utf8"));
  for (const t of texts) if (!phrases[t]) fail(`${l}: no translation of "${t}"`);
}
console.log(bad ? `${bad} failed` : `all passed: ${texts.size} kinds of lines, ${seen.size} stocks and baskets`);
process.exit(bad ? 1 : 0);
