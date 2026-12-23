/**
 * Checks the parts of Market insights that could mislead: the pattern counts, the filter on the model's wording, and old cards.
 * Run: npm run check-insights
 */
import { findPattern } from "../lib/patterns.ts";
import { pastCloses } from "../lib/marketSession.ts";
import { checkAnswer, checkCases } from "../lib/answerCheck.ts";
import { carry } from "../lib/carryCards.ts";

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
const text = (why) => checkAnswer(JSON.stringify({ headline: "Chip export bill hits Sandisk", why, uses: ["news1"] }), ev).ok?.why ?? "";
ok("drops only the sentence with a wrong number", text(good.replace("$580K", "$900K")).startsWith("Congress passed") && !text(good.replace("$580K", "$900K")).includes("$900K"));
ok("refuses a wrong number in the cause", !say(`Sales fell 12% as Congress passed a bill. ${good}`));
ok("drops the sentence with a name that isn't there", !text(good.replace("Micron's", "the Samsung")).includes("Samsung"));
ok("refuses describing instead of explaining", !say("Sandisk is down 6.5% today, which points to a stock-specific move and not a wider one, on heavy trading."));
ok("refuses an answer without news or a filing", !say(good, ["base"]));
ok("drops advice", !text(`${good} It is a good time to add.`).includes("good time"));
ok("drops a prediction", !text(`${good} It will rebound.`).includes("rebound"));
ok("drops links", !text(`${good} See https://example.com.`).includes("http"));
ok("keeps decimals and U.S. whole", text("Congress passed a bill that the U.S. chip sector fears, with Sandisk down 6.5% today. Memory makers fell too.").includes("6.5%"));
ok("refuses an empty answer", !say("", [], ""));
ok("refuses text that isn't JSON", !("ok" in checkAnswer("Sandisk fell.", ev)));

const copied = "Congress passed limits on AI hardware exports, and memory stocks fell with the chip sector today.";
const news = [{ id: "news1", label: "example.com", text: copied }];
const sayNews = (why) => "ok" in checkAnswer(JSON.stringify({ headline: "Export limits hit chips", why, uses: ["news1"] }), news);
ok("refuses an article's own wording", !sayNews(copied));
ok("accepts the same facts in other words", sayNews("Memory makers are falling because Congress voted to restrict exports of AI hardware."));
ok("refuses naming the publisher", !sayNews("According to Example, Congress voted to restrict exports of AI hardware, which hurts memory makers."));

// Bull and bear cases.
const cev = [
  { id: "fin", text: "Nvidia, quarter that ended Oct 25, 2026. Revenue: $115.8 billion, against $57.0 billion in the same quarter a year before, up 103%." },
  { id: "news1", label: "example.com", text: "Nvidia faces new export limits to China. Large customers such as Amazon design their own chips. Its next platform ships in 2027." },
  { id: "price", text: "The price is down 4.0% in 30 days." },
];
const pt = (text, ...uses) => ({ text, uses });
const up1 = pt("Revenue doubled in a year, up 103%, so customers are still spending heavily on its chips.", "fin");
const up2 = pt("A new platform due in 2027 gives big customers a reason to order again.", "news1");
const dn1 = pt("Export limits to China could close off one of its large markets.", "news1");
const dn2 = pt("Amazon and others are building chips of their own, which could mean fewer orders.", "news1");
const cases = (bull, bear, watch = "") => checkCases(JSON.stringify({ bull, bear, watch }), cev);
ok("accepts two sourced points on each side", cases([up1, up2], [dn1, dn2]).ok?.bull.length === 2);
ok("both sides get the same number", cases([up1, up2, pt("Demand for its chips keeps growing as data centers are built.", "news1")], [dn1, dn2]).ok?.bull.length === 2);
ok("one-sided answers are refused", !cases([up1, up2], [dn1]).ok);
ok("a point without a source is left out", !cases([up1, pt("Everyone agrees that this company has the best products.")], [dn1, dn2]).ok);
ok("price alone can't carry a point", !cases([up1, up2], [dn1, pt("The price fell 4.0% in 30 days, which shows weak interest.", "price")]).ok);
ok("a made-up number is left out", !cases([up1, pt("Profit margins reached 75% on its newest products this year.", "fin")], [dn1, dn2]).ok);
ok("ratings and targets are left out", !cases([up1, pt("Analysts gave it a buy rating after the last quarter.", "news1")], [dn1, dn2]).ok);
ok("an empty answer shows nothing", !cases([], []).ok);
ok("a bad watch line is dropped, the cases stay", cases([up1, up2], [dn1, dn2], pt("The price target of 200 dollars is the next test.", "news1")).ok?.watch === undefined);

// Keeping cards up until new ones are ready.
const H = 3600_000;
const card = (id, kind, at, more = {}) => ({ id, kind, at, tone: "red", tag: `${id} today`, headline: id, line: "Fell today on today's news.", source: "s", share: "x", ...more });
const nyMorning = Date.parse("2026-12-22T15:00:00Z");
const ids = (x) => x.map((c) => c.id).join();
const old = [card("market", "market", nyMorning - H), card("why-sndk", "why", nyMorning - H), card("flow", "flow", nyMorning - 2 * H)];
ok("an empty rebuild keeps the cards", ids(carry(old, [], nyMorning, { agent: false })) === "market,why-sndk,flow");
ok("a new card replaces the old one", carry(old, [card("market", "market", nyMorning, { headline: "new" })], nyMorning, { agent: false }).filter((c) => c.kind === "market").map((c) => c.headline).join() === "new");
ok("a stock that turned around loses its reason", ids(carry(old, [], nyMorning, { moves: { SNDK: 0.03 }, agent: true })) === "market,flow");
ok("one that still falls keeps it", ids(carry(old, [], nyMorning, { moves: { SNDK: -0.03 }, agent: true })).includes("why-sndk"));
const next = carry(old, [], nyMorning + 24 * H, { moves: { SNDK: 0.03 }, agent: true });
ok("the next day it says which day it was", next[0].tag === "market on Tuesday" && next[0].line === "Fell on Tuesday on today's news.");
ok("older trade totals say when they were counted", next.find((c) => c.kind === "flow").tag === "flow today, as of Dec 22, 8:00 AM ET");
ok("nothing stays longer than 36 hours", !carry(old, [], nyMorning + 37 * H, { agent: false }).length);
process.exit(bad ? 1 : 0);
