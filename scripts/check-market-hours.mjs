// Checks lib/marketSession.ts against known NYSE moments. No network. Run: npm run check-hours
import { longBreak, nextClose, nextOpen, sessionAt } from "../lib/marketSession.ts";
let bad = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got ${got}, want ${want}`}`);
};
const t = (s) => Date.parse(s);
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const S = [
  ["Tue 2:17am ET", "2026-12-22T07:17Z", "closed"],
  ["Tue 4:00am ET", "2026-12-22T09:00Z", "pre-market"],
  ["Tue 9:29am ET", "2026-12-22T14:29Z", "pre-market"],
  ["Tue 9:30am ET", "2026-12-22T14:30Z", "open"],
  ["Tue 3:59pm ET", "2026-12-22T20:59Z", "open"],
  ["Tue 4:00pm ET", "2026-12-22T21:00Z", "after-hours"],
  ["Tue 8:00pm ET", "2026-12-23T01:00Z", "closed"],
  ["Christmas Eve 12:59pm ET", "2026-12-24T17:59Z", "open"],
  ["Christmas Eve 1:00pm ET", "2026-12-24T18:00Z", "after-hours"],
  ["Christmas Day noon ET", "2026-12-25T17:00Z", "closed"],
  ["Saturday", "2026-12-26T17:00Z", "closed"],
  ["Summer 9:30am ET", "2027-07-06T13:30Z", "open"],
  ["Summer 4:00pm ET", "2027-07-06T20:00Z", "after-hours"],
];
for (const [n, at, want] of S) check(n, sessionAt(t(at)), want);
check("next open, Tue night", iso(nextOpen(t("2026-12-22T07:17Z"))), "2026-12-22T14:30");
check("next close, Christmas Eve", iso(nextClose(t("2026-12-24T15:00Z"))), "2026-12-24T18:00");
check("next open after Christmas Eve", iso(nextOpen(t("2026-12-24T19:00Z"))), "2026-12-28T14:30");
check("first open after clocks change", iso(nextOpen(t("2027-03-13T12:00Z"))), "2027-03-15T13:30");
check("first open after clocks go back", iso(nextOpen(t("2027-11-06T12:00Z"))), "2027-11-08T14:30");
const b = longBreak(t("2026-12-22T07:17Z"));
check("Christmas break starts", iso(b.closesAt), "2026-12-24T18:00");
check("Christmas break is 3 days", b.days, 3);
check("Christmas break is a holiday", b.holiday, true);
check("not in the break yet", b.inside, false);
check("Sunday is inside the break", longBreak(t("2026-12-27T12:00Z")).inside, true);
check("Friday night is inside the break", longBreak(t("2027-01-08T23:00Z")).inside, true);
check("Friday noon is not", longBreak(t("2027-01-08T17:00Z")).inside, false);
console.log(bad ? `${bad} failed` : "All passed");
process.exit(bad ? 1 : 0);
