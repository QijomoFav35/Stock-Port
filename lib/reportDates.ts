/**
 * When the big US reports come out, and whether a sentence about something "due" is still true.
 *
 * Dates are the agencies' own schedules, checked Dec 25, 2026: bea.gov/news/schedule (PCE, GDP), bls.gov/schedule (CPI,
 * jobs) and the Fed's revised 2027 calendar of Nov 12, 2026 (October has no rate decision). They stop at the end of 2027:
 * `npm run check-insights` fails a month before a list runs out.
 */
type Report = { id: string; name: string; about: RegExp; time: [h: number, m: number]; days: string[] };

const year = (y: number, days: string) => days.split(" ").map((d) => `${y}-${d}`);
export const REPORTS: Report[] = [
  { id: "pce", name: "PCE inflation report", about: /\bPCE\b|personal consumption expenditures|personal income and outlays/i, time: [8, 30], days: ["2026-12-23", ...year(2027, "01-28 02-25 03-31 04-29 05-27 06-25 07-29 08-25 09-30 10-28 11-24 12-22")] },
  { id: "gdp", name: "GDP report", about: /\bGDP\b|gross domestic product/i, time: [8, 30], days: ["2026-12-23", ...year(2027, "01-28 02-25 03-31 04-29 05-27 06-25 07-29 08-25 09-30 10-28 11-24 12-22")] },
  { id: "cpi", name: "CPI inflation report", about: /\bCPI\b|consumer price index/i, time: [8, 30], days: ["2026-12-10", ...year(2027, "01-13 02-11 03-10 04-13 05-12 06-10 07-14 08-11 09-14 10-14 11-10 12-10")] },
  { id: "jobs", name: "jobs report", about: /\b(jobs|payrolls|employment) report\b|nonfarm payrolls|employment situation/i, time: [8, 30], days: ["2026-12-04", ...year(2027, "01-08 02-05 03-05 04-02 05-07 06-04 07-02 08-06 09-03 10-08 11-05 12-03")] },
  { id: "fed", name: "Fed rate decision", about: /\bFOMC\b|\b(Fed|Federal Reserve)(['’]s)? (next |rate |interest rate |policy )*(meeting|decision)\b|\brate decision\b/i, time: [14, 0], days: ["2026-12-09", ...year(2027, "01-27 03-17 04-28 06-09 07-28 09-15 11-17"), "2028-01-26"] },
];

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const NY = "America/New_York";
const nyHour = (ms: number) => Number(new Date(ms).toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: NY }));
/** A time of day in New York, which is 4 or 5 hours behind. */
const moment = (day: string, h: number, m: number) => {
  const summer = Date.parse(`${day}T00:00:00Z`) + (h + 4) * HOUR + m * 60_000;
  return nyHour(summer) === h ? summer : summer + HOUR;
};
const date = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: NY });

export function lastAndNext(r: Report, now: number): { last?: number; next?: number } {
  const all = r.days.map((d) => moment(d, ...r.time));
  return { last: all.findLast((t) => t <= now), next: all.find((t) => t > now) };
}

/** For the model: what is out and what is still to come. */
export const calendarText = (now: number) =>
  `Official US report dates. ${REPORTS.map((r) => {
    const { last, next } = lastAndNext(r, now);
    return `${r.name}: ${last ? `the latest came out on ${date(last)}` : ""}${last && next ? ", " : ""}${next ? `the next comes on ${date(next)}` : ""}.`;
  }).join(" ")}`;

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
/** Words that say something is still ahead. "Due to" is a cause. */
const AHEAD = "(?:due(?! to\\b)|upcoming|scheduled|await(?:s|ing)?|waiting for|ahead of|loom(?:s|ing)|set for|expected (?:on|this|next|later)|coming (?:up|out|on|this|next|later)|comes? out|to be (?:released|published)|will be (?:released|published)|on deck|tomorrow|(?:later )?this week|next week|next)";
const DATED = new RegExp(`\\b${AHEAD}\\b[^.]{0,40}?\\b${MONTH} (\\d{1,2})(?!\\d)`, "gi");
const WEEKDAY = new RegExp(`\\b${AHEAD}\\b[^.]{0,25}?\\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\\b`, "i");
const sentences = (s: string) => s.match(/[^.!?]+(?:[.!?](?=\S)[^.!?]*)*[.!?]*/g) ?? [];

/** The day meant by "Jan 28": the one closest to now. */
function dayMeant(month: string, day: string, now: number): number {
  const y = new Date(now).getUTCFullYear();
  const i = MONTHS.indexOf(month.slice(0, 3).toLowerCase());
  return [y - 1, y, y + 1].map((x) => Date.UTC(x, i, Number(day), 12)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
}

/**
 * Why a text can't be shown at `now`: it calls something coming that is already over, or it gives a weekday, which means
 * another day a week later. Undefined when it is fine. The same check runs when a text is written and every time it is shown.
 */
export function staleClaim(text: string, now: number): string | undefined {
  for (const s of sentences(text)) {
    for (const r of REPORTS) {
      const near = new RegExp(`(?:${r.about.source})[^.\\d]{0,24}?\\b${AHEAD}\\b|\\b${AHEAD}\\b[^.\\d]{0,24}?(?:${r.about.source})`, "i");
      if (!near.test(s)) continue;
      const { last, next } = lastAndNext(r, now);
      const say = `the latest ${r.name} is already out${last ? ` (${date(last)})` : ""}${next ? `, and the next comes on ${date(next)}` : ""}`;
      if (!next) return say;
      const named = [...s.matchAll(new RegExp(`\\b${MONTH} (\\d{1,2})(?!\\d)`, "gi"))].map((m) => date(dayMeant(m[1], m[2], now)));
      const month = new Date(next).toLocaleDateString("en-US", { month: "short", timeZone: NY });
      const right = named.length ? named.includes(date(next)) : new RegExp(`\\b${AHEAD}\\b[^.]{0,30}?\\b${month}`, "i").test(s) || next - now < 7 * DAY;
      if (!right) return say;
    }
    for (const m of s.matchAll(DATED)) if (dayMeant(m[1], m[2], now) + 12 * HOUR < now) return `${m[1]} ${m[2]} is in the past, so it can't be called coming`;
    if (WEEKDAY.test(s)) return "give a coming event its calendar date, such as Jan 28, not a weekday";
  }
  return undefined;
}

/** Many addresses carry their date: /2026/12/23/, 2026-12-23 or dec-23-2026. */
export function dateInUrl(url: string): number | undefined {
  const a = url.match(/(?:^|[/_-])(20\d\d)[/_-]?(0[1-9]|1[0-2])[/_-]?(0[1-9]|[12]\d|3[01])(?=[/_.-]|$)/);
  if (a) return Date.parse(`${a[1]}-${a[2]}-${a[3]}T23:59:00Z`) || undefined; // the end of that day, so one from the first day still counts
  const b = url.match(/(?:^|[/_-])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*-(\d{1,2})-(20\d\d)(?=[/_.-]|$)/i);
  return b ? Date.parse(`${b[1]} ${b[2]}, ${b[3]} 23:59 UTC`) || undefined : undefined;
}
