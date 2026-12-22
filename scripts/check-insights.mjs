/**
 * Checks the two parts of Market insights that could mislead: the pattern counts, and the filter on the model's wording.
 * Run: npm run check-insights
 */
import { findPattern } from "../lib/patterns.ts";
import { pastCloses } from "../lib/marketSession.ts";
import { checkAnswer } from "../lib/answerCheck.ts";

let bad = 0;
const ok = (name, pass) => {
  console.log(`${pass ? "ok  " : "FAIL"} ${name}`);
  if (!pass) bad++;
};
const now = Date.parse("2026-12-22T12:00:00Z"); // Tuesday morning
const days = pastCloses(now, 85);
// Every Tuesday +1%, every other day -0.1%.
let p = 100;
const closes = days.map((ms) => {
  p *= new Date(ms).getUTCDay() === 2 ? 1.01 : 0.999;
  return [ms / 1000, p];
});
const tue = findPattern(closes, Date.parse("2026-12-22T21:00:00Z"));
ok("finds the Tuesday pattern", tue?.kind === "weekday" && tue.up === tue.n && Math.abs(tue.median - 0.01) < 1e-9);
ok("compares it with all days", tue && tue.baseUp < 0.3);
ok("a Wednesday shows the opposite", findPattern(closes, Date.parse("2026-12-23T21:00:00Z"))?.up === 0);
ok("too little history gives nothing", findPattern(closes.slice(-12), now) === undefined);
const holed = closes.filter((_, i) => i < 30 || i > 40);
ok("a hole in the data is not a one-day move", findPattern(holed, Date.parse("2026-12-22T21:00:00Z"))?.hi <= 0.0101);

const ev = [
  { id: "task", text: "Explain why Sandisk (SNDK) is down 6.5% today." },
  { id: "news1", text: 'benzinga.com, Dec 22: "Sandisk Stock Tumbles as Congress Passes AI Chip Export Bill". Micron said it expects NAND supply to stay as tight as in 2026.', label: "benzinga.com" },
  { id: "base", text: "On Base in 24 hours, traders net sold $580K of Sandisk.", label: "Base pool trades" },
];
const good = "Congress passed a bill that limits exports of AI chips, and memory makers sold off with the rest of the chip sector. It adds to Micron's cautious outlook. On Base, traders net sold $580K of Sandisk.";
const say = (why, uses = ["news1"], headline = "Chip export bill hits Sandisk") => "ok" in checkAnswer(JSON.stringify({ headline, why, uses }), ev);
ok("accepts a cause from the evidence", say(good));
ok("refuses a number that isn't there", !say(good.replace("$580K", "$900K")));
ok("refuses a name that isn't there", !say(good.replace("Micron's", "the Samsung")));
ok("refuses describing instead of explaining", !say("Sandisk is down 6.5% today, which points to a stock-specific move and not a wider one, on heavy trading."));
ok("refuses an answer without news or a filing", !say(good, ["base"]));
ok("refuses advice", !say(`${good} It is a good time to add.`));
ok("refuses a prediction", !say(`${good} It will rebound.`));
ok("refuses links", !say(`${good} See https://example.com.`));
ok("refuses an empty answer", !say("", [], ""));
ok("refuses text that isn't JSON", !("ok" in checkAnswer("Sandisk fell.", ev)));
process.exit(bad ? 1 : 0);
