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

const ev = [{ id: "move", text: "Nvidia is down 4.1% today." }, { id: "sec-1", text: "Nvidia reported results in an SEC filing on Dec 21.", label: "SEC 8-K" }];
const say = (why, uses = ["sec-1"]) => checkAnswer(JSON.stringify({ why, uses }), ev);
ok("accepts wording from the evidence", !!say("Nvidia is down 4.1% today, which comes as it reported results on Dec 21."));
ok("refuses a number that isn't in the evidence", !say("Nvidia is down 4.1% today after revenue missed by 12%, per its filing."));
ok("refuses advice", !say("Nvidia is down 4.1% today after results, a good time to add to a position."));
ok("refuses a prediction", !say("Nvidia is down 4.1% today after results on Dec 21, but it will rebound soon."));
ok("refuses a source it wasn't given", !say("Nvidia is down 4.1% today after it reported results on Dec 21.", ["news9"]));
ok("refuses links", !say("Nvidia is down 4.1% today after results on Dec 21, read https://example.com."));
ok("refuses text that isn't JSON", !checkAnswer("Nvidia fell.", ev));
process.exit(bad ? 1 : 0);
