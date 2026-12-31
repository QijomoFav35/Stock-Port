// The lines in the home page's box: news and actions in turns, no news line tells people to trade, no action gives a reason
// or a promise, each opens a page and is translated, and each stock and basket gets its turn. Run: npm run check-ideas
import { readFileSync } from "node:fs";
import { BASKETS, UNIVERSE } from "../lib/baskets.ts";
import { readOrder } from "../lib/orderText.ts";
import { BUYS, TURNS, ideas, liveLines, ordering } from "../lib/promptIdeas.ts";

let bad = 0;
const fail = (t) => (bad++, console.log("FAIL ", t));

// A busy day up, the same day down, a closed market, and a fresh start that knows nothing.
const cards = (up) => ["why", "onchain", "premarket", "gap", "corp", "hint", "weekend", "market", "risk"].map((kind, i) => ({ kind, symbol: UNIVERSE[i], up }));
const move = (k) => UNIVERSE.map((symbol, i) => ({ symbol, d1: k * (i - 8) * 0.004 }));
const days = [
  { open: true, moves: move(1), baskets: [{ id: "chip-port", d1: 0.02 }], flow: UNIVERSE.map((symbol, i) => ({ symbol, net: (i - 9) * 20_000 })), cards: cards(true) },
  { open: false, moves: move(-1), baskets: [{ id: "cloud-port", d1: -0.02 }], flow: [], cards: cards(false) },
  { open: true, moves: UNIVERSE.map((symbol) => ({ symbol, d1: 0.0001 })), cards: [] },
  { open: false },
];

/** Telling someone to trade, how much, or that it will pay. */
const ADVICE = /\b(buy|sell|short|long|invest|trade now|should|must|don'?t|need to|best|safe bet|opportunit\w+|cheap|undervalued|overvalued|profit|gains?|before it|miss out|hurry|now is|will (?:rise|fall|go)|\$\d)/i;
/** An action is a button: it may name the trade, never why, which way, or that it will pay. */
const PUSH = /\b(should|must|don'?t|need to|best|safe bet|opportunit\w+|cheap|undervalued|overvalued|profit|gains?|before it|miss out|hurry|now|will|up|down|pump\w*|dump\w*|trending|hot|because)\b/i;
const texts = new Set();
const actions = new Set();
const seen = new Set();
for (const f of days) {
  const live = liveLines(f);
  for (const x of live) texts.add(x.text);
  if (!f.moves && live.length) fail("lines about nothing");
  for (const cases of [[...UNIVERSE], ["NVDAc"], []])
    for (const may of [{ trade: true, perps: true }, { trade: true, perps: false }, { trade: false, perps: false }])
      for (let n = 0; n < TURNS; n++) {
        const list = ideas(n % 7, n, live, cases, may);
        const acts = list.map((x) => x.act ?? "news").join(" ");
        const want = may.perps ? "news trade perps news trade news" : may.trade ? "news trade news news trade news" : "news news news news news news";
        if (acts !== want) fail(`turn ${n}: the mix is ${acts}`);
        if (list.length !== 6) fail(`turn ${n}: ${list.length} lines`);
        if (new Set(list.filter((x) => x.name).map((x) => x.name)).size !== list.filter((x) => x.name).length) fail(`turn ${n}: a company twice`);
        for (const x of list) {
          (x.act ? actions : texts).add(x.text);
          if (x.name) seen.add(x.name);
          if (!x.href?.startsWith("/")) fail(`${x.text}: no page to open`);
          if (/perps|long or short/.test(x.text) && !may.perps) fail(`${x.text}: perps where they are off`);
          if (/bull and bear/.test(x.text) && !cases.includes(x.name)) fail(`${x.name} has no case to read`);
          if (x.text.includes("{1}") !== !!x.num) fail(`${x.text}: the number is off`);
        }
      }
}
if (liveLines(days[2]).length) fail("a stock that didn't move is called up or down");
for (const t of texts) if (ADVICE.test(t)) fail(`reads as advice: "${t}"`);
for (const t of actions) if (PUSH.test(t)) fail(`an action that pushes: "${t}"`);
for (const name of [...UNIVERSE, ...BASKETS.map((b) => b.name)]) if (!seen.has(name)) fail(`${name} never has a turn`);
for (const l of ["es", "pt", "zh", "fr", "tr"]) {
  const phrases = JSON.parse(readFileSync(new URL(`../lib/lang/${l}.json`, import.meta.url), "utf8"));
  for (const t of [...texts, ...actions]) if (!phrases[t]) fail(`${l}: no translation of "${t}"`);
}
// Orders only finish what someone started to type.
for (const b of BUYS) if (readOrder(b)?.kind !== "buy") fail(`the chat can't read "${b}"`);
for (const [q, want] of [["", false], ["amd", false], ["what is", false], ["buy", true], ["sell all", true], ["big 7", false], ["spacex", false]]) if (ordering(q) !== want) fail(`"${q}" ${want ? "starts" : "doesn't start"} an order`);
console.log(bad ? `${bad} failed` : `all passed: ${texts.size} kinds of news lines, ${actions.size} actions, ${seen.size} stocks and baskets`);
process.exit(bad ? 1 : 0);
