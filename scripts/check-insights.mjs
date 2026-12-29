/**
 * Checks the parts of Market insights that could mislead: the pattern counts, the filter on the model's wording, and old cards.
 * Run: npm run check-insights
 */
import { resultsPoints } from "../lib/resultsPoints.ts";
import { trusted } from "../lib/newsSites.ts";
import { findPattern } from "../lib/patterns.ts";
import { pastCloses } from "../lib/marketSession.ts";
import { checkAnswer, checkCases, hollow } from "../lib/answerCheck.ts";
import { carry } from "../lib/carryCards.ts";
import { readFileSync } from "node:fs";
import { addSwaps } from "../lib/flowSlots.ts";
import { inOrder, intradayCard, leanOf, onchainCard, topLeans } from "../lib/onchainCards.ts";
import { calendarText, dateInUrl, lastAndNext, REPORTS, staleClaim } from "../lib/reportDates.ts";
import { inLine, readEditor, soundsOff } from "../lib/sense.ts";
import { inTerms, offTerm } from "../lib/terms.ts";
import { settle } from "../lib/factCheck.ts";
import { leadershipText } from "../lib/secFilings.ts";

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
ok("one-sided answers are refused", !cases([up1, up2], []).ok);
ok("one good point on each side is enough", cases([up1, up2], [dn1]).ok?.bull.length === 1);
ok("a point without a source is left out", !cases([pt("Everyone agrees that this company has the best products.")], [dn1, dn2]).ok);
ok("price alone can't carry a point", !cases([up1, up2], [pt("The price fell 4.0% in 30 days, which shows weak interest.", "price")]).ok);
ok("a made-up number is left out", !cases([pt("Profit margins reached 75% on its newest products this year.", "fin")], [dn1, dn2]).ok);
ok("ratings and targets are left out", !cases([pt("Analysts gave it a buy rating after the last quarter.", "news1")], [dn1, dn2]).ok);
ok("a line that only says the price moved is left out", !cases([up1, up2], [pt("Shares dropped in recent trading, signaling negative momentum for the stock.", "news1")]).ok && hollow("Analysts rate Sandisk with an average recommendation of Buy, reflecting positive sentiment."));
ok("a move with its reason stays", !hollow("ServiceNow shares fell 27% after management disclosed that early contract renewals would hurt growth."));
ok("an empty answer shows nothing", !cases([], []).ok);
ok("a bad watch line is dropped, the cases stay", cases([up1, up2], [dn1, dn2], pt("The price target of 200 dollars is the next test.", "news1")).ok?.watch === undefined);

// Keeping cards up until new ones are ready.
const H = 3600_000;
const card = (id, kind, at, more = {}) => ({ id, kind, at, tone: "red", tag: `${id} today`, headline: id, line: "Fell today on today's news.", source: "s", share: "x", checked: at, ...more });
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

// Events that are over must not be told as coming (both sentences were live on Dec 25, 2026).
const xmas = Date.parse("2026-12-25T14:00:00Z");
const pce = "The core PCE inflation report due Thursday will shape expectations for another 25-basis-point Fed hike in January.";
ok("PCE that is already out isn't due", staleClaim(pce, xmas)?.includes("Dec 23, 2026"));
ok("a report the day before it comes out is fine", !staleClaim("The PCE report due Dec 23 will show how fast prices rise.", Date.parse("2026-12-22T14:00:00Z")));
ok("the same sentence goes once it is out", !!staleClaim("The PCE report due Dec 23 will show how fast prices rise.", Date.parse("2026-12-23T13:31:00Z")));
ok("the next report with its date is fine", !staleClaim("The next PCE report is due Jan 28.", xmas));
ok("a wrong date for the next report isn't", !!staleClaim("The next PCE report is due Jan 20.", xmas));
ok("results of a report are fine", !staleClaim("Core PCE rose 3.4% in a year, hotter than expected, so yields rose.", xmas));
ok("due to is a cause, not a date", !staleClaim("Chip stocks fell due to weak PCE data and lower demand on Thursday.", xmas));
ok("the Fed meeting with its date is fine", !staleClaim("Traders see a rate hike at the next Fed meeting on Jan 27.", xmas));
ok("a rate hike in January is fine", !staleClaim("Fed hike odds for January rose, which hurts tech.", xmas));
ok("any coming event needs a date, not a weekday", !!staleClaim("A ruling on chip exports is due Thursday.", xmas));
ok("a past date can't be coming", !!staleClaim("A vote on the bill is scheduled for Dec 18.", xmas) && !staleClaim("A vote on the bill is scheduled for Jan 12.", xmas));
ok("a past date across the new year", !!staleClaim("Results are due Dec 30.", Date.parse("2027-01-03T14:00:00Z")));
ok("the answer check uses it", !("ok" in checkAnswer(JSON.stringify({ headline: "PCE inflation data pressures tech", why: pce, uses: ["news1"] }), [{ id: "news1", label: "example.com", text: "Core PCE inflation is due Thursday. Odds of a 25 basis point Fed hike in January." }], xmas)));
ok("a kept card goes when its event has passed", carry([card("market", "market", xmas - H, { line: pce })], [], xmas, { agent: false }).length === 0);
ok("summer and winter time", new Date(lastAndNext(REPORTS[0], Date.parse("2027-07-01T00:00:00Z")).next).toISOString() === "2027-07-29T12:30:00.000Z" && new Date(lastAndNext(REPORTS[0], xmas).next).toISOString() === "2027-01-28T13:30:00.000Z");
ok("the model gets the dates", calendarText(xmas).includes("the latest came out on Dec 23, 2026, the next comes on Jan 28, 2027"));
for (const r of REPORTS) ok(`${r.name}: dates for at least another month (add next year's dates to lib/reportDates.ts)`, lastAndNext(r, Date.now()).next - Date.now() < 100 * 24 * H && Date.parse(r.days.at(-1)) - Date.now() > 30 * 24 * H);

// Who runs the company: the filings say how it ended.
const lead = { id: "sec-lead", label: "SEC 8-K", text: "Changes at the top of Nvidia, oldest first.\nNov 12: The Board accepted the resignation of Jen-Hsun Huang and appointed Colette M. Kress interim Chief Executive Officer.\nNov 23: The Board reinstated Jen-Hsun Huang as President and Chief Executive Officer.\nDec 9: The President and Chief Executive Officer resigned on November 11, 2026. He forfeited unvested equity awards." };
const withLead = (bear) => checkCases(JSON.stringify({ bull: [up1, up2], bear: [dn1, bear], watch: "" }), [...cev, lead], xmas);
const gone = "A corporate-governance probe and temporary CEO replacement raise leadership uncertainty.";
ok("a CEO change needs the company's filing", !cases([up1, up2], [pt(gone, "news1")]).ok);
ok("a CEO who is back can't be told as gone", !withLead(pt(gone, "news1", "sec-lead")).ok?.bear.some((p) => p.text === gone));
ok("the whole story is fine", !!withLead(pt("Its CEO resigned in November and was reinstated days later, which raises questions about oversight.", "sec-lead")).ok);
// The second check: a line needs a real quote, its numbers and a source that is good enough.
const fe = [
  { id: "news1", label: "reuters.com", url: "https://www.reuters.com/a", at: xmas - H, text: 'reuters.com, Dec 24: "Chip stocks fall". Nvidia fell after a broker cut its view, citing slower orders for 2027.' },
  { id: "news2", label: "tinyblog.example", url: "https://tinyblog.example/b", at: xmas - H, text: "tinyblog.example, Dec 24: Two lawmakers bought 5000 shares of Oracle last week." },
  { id: "news3", label: "other.example", url: "https://other.example/c", at: xmas - H, text: "other.example, Dec 24: A filing shows two lawmakers bought 5000 shares of Oracle." },
  { id: "news4", label: "tinyblog.example", url: "https://www.tinyblog.example/d", text: "tinyblog.example: Lawmakers bought Oracle shares, 5000 in all, a reader says." },
  { id: "base", label: "Base pool trades", text: "On Base in 24 hours, traders net sold $727K of Nvidia." },
];
const cut = { id: "a", text: "Nvidia fell after a broker cut its view on slower orders for 2027.", cause: true };
const law = { id: "b", text: "Two lawmakers bought 5000 shares of Oracle.", cause: true };
const run = (claim, checks) => settle(typeof checks === "string" ? checks : JSON.stringify({ checks }), [claim], fe).get(claim.id).verdict;
const yes = (id, ...proof) => [{ id, verdict: "supported", proof: proof.map(([source, quote]) => ({ source, quote })) }];
const q1 = ["news1", "fell after a broker cut its view, citing slower orders for 2027"];
ok("fact check: a proven line passes", run(cut, yes("a", q1)) === "supported");
ok("fact check: an invented quote fails", run(cut, yes("a", ["news1", "Nvidia collapsed after a broker cut its view for 2027"])) === "unsupported");
ok("fact check: a quote from another source fails", run(cut, yes("a", ["news2", q1[1]])) === "unsupported");
ok("fact check: 'supported' without proof fails", run(cut, yes("a")) === "unsupported");
ok("fact check: a tiny quote fails", run(cut, yes("a", ["news1", "2027"])) === "unsupported");
ok("fact check: a number that isn't in the proof fails", run({ ...cut, text: "Nvidia fell 9% after a broker cut its view for 2027." }, yes("a", q1)) === "unsupported");
ok("fact check: one unknown site isn't enough", run(law, yes("b", ["news2", "Two lawmakers bought 5000 shares"])) === "unsupported");
ok("fact check: the same site twice isn't two sources", run(law, yes("b", ["news2", "Two lawmakers bought 5000 shares"], ["news4", "Lawmakers bought Oracle shares, 5000 in all"])) === "unsupported");
ok("fact check: two different sites are", run(law, yes("b", ["news2", "Two lawmakers bought 5000 shares"], ["news3", "two lawmakers bought 5000 shares"])) === "supported");
ok("fact check: our own flow data can carry a flow line", run({ id: "c", text: "Traders on Base net sold $727K of Nvidia." }, yes("c", ["base", "traders net sold $727K of Nvidia"])) === "supported");
ok("fact check: but never the reason", run({ id: "c", text: "Traders on Base net sold $727K of Nvidia.", cause: true }, yes("c", ["base", "traders net sold $727K of Nvidia"])) === "unsupported");
ok("fact check: outdated and contradicted win over supported", run(cut, [...yes("a", q1), { id: "a", verdict: "outdated" }]) === "outdated" && run(cut, [...yes("a", q1), { id: "a", verdict: "contradicted" }]) === "contradicted");
ok("fact check: a skipped line or a broken answer fails", run(cut, []) === "unsupported" && run(cut, "Sure! All of these look right.") === "unsupported");
ok("a card from before the fact check isn't kept", carry([{ ...card("market", "market", xmas - H), checked: undefined }], [], xmas, { agent: false }).length === 0);
ok("reads the date in an address", new Date(dateInUrl("https://x.com/premarket-brief-dec-23-2026-pce")).toISOString().startsWith("2026-12-23") && new Date(dateInUrl("https://x.com/2026/12/22/story")).toISOString().startsWith("2026-12-22") && dateInUrl("https://x.com/story-14208") === undefined);
ok("reads the people part of a filing", leadershipText("<p>Item&#160;5.02. Compensatory Arrangements of Certain Officers.</p><p>On November 22, 2026, the Board reinstated Mr. Huang as CEO. His salary is $1.</p><p>Item 9.01. Exhibits</p>") === "On November 22, 2026, the Board reinstated Mr. Huang as CEO.");
// Whales on Base are trades of $100K or more.
const day = (b, nb, s, ns, rest = 0) => ({ buyUsd: b + Math.max(rest, 0), sellUsd: s + Math.max(-rest, 0), whaleBuyUsd: b, whaleBuys: nb, whaleSellUsd: s, whaleSells: ns });
const slots = new Map();
addSwaps(slots, [{ symbol: "NVDAc", tx: "a", slot: 1, usd: -109_806 }, { symbol: "NVDAc", tx: "b", slot: 1, usd: 99_999 }, { symbol: "NVDAc", tx: "c", slot: 1, usd: 60_000 }, { symbol: "NVDAc", tx: "c", slot: 1, usd: 40_000 }]);
const nv = slots.get("1|NVDAc");
ok("$100K is a whale, $99,999 isn't, and one transaction counts as one trade", nv.whaleSells === 1 && nv.whaleBuys === 1 && nv.whaleBuyUsd === 100_000);
ok("no whale trade, no card", leanOf("METAc", day(0, 0, 0, 0, 500e3), undefined) === undefined);
ok("whales on both sides are no lean", leanOf("ANTc", day(500e3, 3, 450e3, 3), undefined) === undefined);
const solo = onchainCard(leanOf("NVDAc", day(0, 0, 110e3, 1, -22e3), undefined), "Nvidia", "NVDA", "closed", -0.8);
ok("one trade is an alert, not distribution", solo.tag === "Whale alert" && solo.headline === "A whale sold $110K of Nvidia" && !/distribut|bearish/i.test(solo.line));
const metaLean = leanOf("METAc", day(420e3, 3, 110e3, 1), day(0, 0, 0, 0));
const sndk = leanOf("SNDKc", day(0, 0, 350e3, 2), undefined);
ok("shows the clearest buying and the clearest selling", topLeans([leanOf("AMDc", day(0, 0, 120e3, 1), undefined), metaLean, sndk, undefined]).map((l) => l.symbol).join() === "METAc,SNDKc");
const plain = onchainCard(metaLean, "Meta", "META", "closed", -0.56);
ok("without a proven reason only numbers are shown", plain.headline === "Whales are accumulating Meta" && plain.line.includes("3 buys for $420K, 1 sell for $110K. That is a net inflow of $310K") && plain.line.includes("0.6% discount") && !/likely|bullish/i.test(plain.line));
ok("a reason is called likely, never a forecast", /Likely catalyst: .*bullish. Not a forecast/.test(onchainCard(metaLean, "Meta", "META", "closed", 0.4, { reason: "X happened." }).line));
const kinds = (s) => inOrder(["weekend", "why", "flow", "market", "gap", "onchain", "intraday", "premarket"].map((kind) => ({ kind })), s).map((c) => c.kind);
ok("closed: onchain comes before last session's story", kinds("closed").indexOf("onchain") < kinds("closed").indexOf("market"));
ok("open: intraday comes first", kinds("open")[0] === "intraday" || kinds("open")[1] === "intraday");
ok("intraday names the biggest move", intradayCard(["A", "B", "C", "D", "E"].map((x, i) => ({ name: x, symbol: x + "c", ticker: x, d1: (i - 2) / 100 - (i === 0 ? 0.01 : 0) }))).headline.startsWith("A is down 3.0% intraday"));
const monday = Date.parse("2026-12-28T15:00:00Z");
const mstrOld = [{ id: "why-mstr", kind: "why", tone: "green", tag: "MSTR +7.6% on Thursday", headline: "h", line: "l", share: "s", at: monday - 60_000, checked: monday }];
ok("the last session's story goes once a new one trades", carry(mstrOld, [], monday, { moves: { MSTR: 0.05 }, agent: true, live: true }).length === 0);
ok("and stays while the market is closed", carry(mstrOld, [], monday - 48 * 3600_000 + 120_000, { agent: true }).length === 1);

// Market terms only. The files below write the cards, so no plain phrase may stand in their text.
ok("plain words become market terms", inTerms("Large traders bought while smaller ones sold.") === "Whales bought while retail sold.");
ok("proper names and other words stay", inTerms("Large language models helped Big Tech.") === "Large language models helped Big Tech.");
for (const f of ["marketRead", "onchainCards", "preMarket", "insights", "onchainWhy", "thesis"]) {
  const off = offTerm(readFileSync(new URL(`../lib/${f}.ts`, import.meta.url), "utf8"));
  ok(`lib/${f}.ts uses market terms${off ? `, found "${off}"` : ""}`, !off);
}
ok("an AI answer comes out in market terms", checkAnswer(JSON.stringify({ headline: "Chip export bill hits Sandisk", why: good + " Large traders sold.", uses: ["news1"] }), ev).ok?.why.includes("Whales sold"));

// The desk check.
const split = onchainCard(leanOf("METAc", day(420e3, 3, 110e3, 1, -198e3), undefined), "Meta", "META", "closed", -0.5, { reason: "X happened." }).line;
ok("whales against the market and price reads mixed", split.includes("The rest of the market is on the other side") && split.includes("price has not followed") && split.includes("reads mixed"));
ok("a flip leads the headline", onchainCard(leanOf("METAc", day(420e3, 3, 110e3, 1), day(0, 0, 110e3, 1)), "Meta", "META", "closed").headline === "Whales flip to selling Meta");
ok("a guess at institutions behind Base trades is caught", !!soundsOff("New chip launch lifts Nvidia", "On Base, traders sold $415 K overall but large‑ticket buyers netted $21 K, showing modest institutional support."));
ok("guessing who traded is caught", !!soundsOff("Bitcoin lifts Strategy", "Retail sold $56K, suggesting whales drove the buying."));
ok("a circular reason is caught", !!soundsOff("Nvidia rallies", "Strong buying pushed the shares higher."));
ok("a bearish headline on a rally is caught", !!soundsOff("Export bill hits Sandisk", "Congress passed a bill.", 1) && !soundsOff("Export bill hits Sandisk", "Congress passed a bill.", -1));
ok("a missing number is caught", !!soundsOff("Meta", "Volume was $NaN."));
ok("good text passes", !soundsOff("Chip export bill hits Sandisk", good, -1));
const mini = (id, headline) => ({ id, kind: "flow", tone: "blue", tag: "", headline, line: "Volume was $5M.", source: "", share: "" });
ok("no headline twice", inLine([mini("a", "Same"), mini("b", "Same")]).length === 1);
ok("a kept market story can't quote old flows next to the live card", inLine([{ ...mini("m", "Chip curbs hit tech"), kind: "market", line: "Base order flow shows net outflows from most tech stocks." }, mini("f", "Rotation")]).map((c) => c.id).join() === "f");
ok("the editor's no counts, and no answer isn't a yes", readEditor('{"pass":false,"problem":"Old news."}') === "Old news." && !!readEditor("") && readEditor('{"pass":true,"problem":""}') === undefined);

{
  const end = Date.parse("2026-09-30");
  const say = (r, btc) => { const p = resultsPoints({ end, url: "", ...r }, btc); return { up: p.bull.map((x) => x.text), down: p.bear.map((x) => x.text) }; };
  const g = say({ revenue: [127.6e9, 102.3e9], profit: [26.5e9, 35e9], extra: [{ what: "Long-term debt", v: [125.1e9, 21.6e9] }] });
  ok("a results line names the year before and the quarter", g.up[0] === "Revenue rose 25% from a year before to $127.6 billion in the quarter that ended Sep 30, 2026.");
  ok("falling profit is a bear point", g.down[0].startsWith("Net income fell 24% from a year before"));
  ok("a very large change is given in dollars", g.down[1] === "Long-term debt rose from $21.6 billion a year before to $125.1 billion.");
  ok("the bitcoin note is always there", /change in value of the bitcoin/.test(say({ profit: [19.5e9, 2.8e9] }, true).up[0]));
  ok("a loss turned into profit has no percentage", say({ profit: [4.4e9, -1.1e9] }).up[0] === "Net income was $4.4 billion in the quarter that ended Sep 30, 2026, after a net loss of $1.1 billion a year before.");
  ok("a loss is a bear point", say({ profit: [-2e8, 1e8] }).down[0].startsWith("Net loss was $200 million"));
  ok("costs are set against revenue", say({ revenue: [120, 100], extra: [{ what: "Operating expenses", v: [150, 100] }] }).down[0].endsWith("while revenue rose 20%."));
  ok("a full year is called a year", say({ year: true, revenue: [2e9, 1e9] }).up[0].includes("in the year that ended"));
  ok("no figures, no lines", resultsPoints(undefined).bull.length === 0 && say({ revenue: [1e9] }).up.length === 0);
}
ok("known newsrooms are trusted, look-alikes are not", trusted("reuters.com") && trusted("uk.reuters.com") && trusted("sec.gov") && !trusted("notreuters.com") && !trusted("reuters.com.xyz") && !trusted("sec.gov.xyz"));
process.exit(bad ? 1 : 0);
