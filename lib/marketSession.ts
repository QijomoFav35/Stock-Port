/**
 * NYSE hours for anything a person or an agent reads: regular session 9:30 to 16:00 New York time, 13:00 on early
 * closes, pre-market from 4:00, after hours to 20:00.
 *
 * lib/marketClock.ts is a different clock: the weekend and holiday window written into LoanGuard. Loan rules use that
 * one, because it has to match the contract. Labels, countdowns and agent answers use this one.
 */
import { marketClosed } from "./marketClock.ts";

/** Full-day closures and 13:00 closes, Sep 2026 to Dec 2027 (NYSE calendar). Add 2028 before Dec 2027. */
const HOLIDAYS = new Set([
  "2026-09-07", "2026-11-26", "2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26",
  "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);
const EARLY_CLOSE = new Set(["2026-11-27", "2026-12-24", "2027-11-26"]);

const OPEN = 9 * 60 + 30;
const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

export type Session = "open" | "pre-market" | "after-hours" | "closed";

const NY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function ny(ms: number): { day: string; min: number } {
  const p = Object.fromEntries(NY.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
const addDays = (day: string, n: number) => new Date(noon(day) + n * DAY_MS).toISOString().slice(0, 10);
const closeMin = (day: string) => (EARLY_CLOSE.has(day) ? 13 * 60 : 16 * 60);

function tradingDay(day: string): boolean {
  const w = new Date(noon(day)).getUTCDay();
  return w !== 0 && w !== 6 && !HOLIDAYS.has(day);
}

/** The moment it is `min` minutes past midnight in New York on `day`. The offset is 4 or 5 hours. */
function at(day: string, min: number): number {
  const utc = Date.parse(`${day}T00:00:00Z`) + min * MIN_MS;
  const summer = utc + 4 * 3600_000;
  const p = ny(summer);
  return p.day === day && p.min === min ? summer : utc + 5 * 3600_000;
}

/** The first trading day on or after `day`. */
function nextTradingDay(day: string): string {
  let d = day;
  while (!tradingDay(d)) d = addDays(d, 1);
  return d;
}

export function sessionAt(ms: number): Session {
  const { day, min } = ny(ms);
  if (!tradingDay(day)) return "closed";
  const close = closeMin(day);
  if (min >= OPEN && min < close) return "open";
  if (min >= 4 * 60 && min < OPEN) return "pre-market";
  // Early-close days end after-hours trading at 17:00.
  return min >= close && min < (close === 13 * 60 ? 17 * 60 : 20 * 60) ? "after-hours" : "closed";
}

export function nextOpen(ms: number): number {
  const day = nextTradingDay(ny(ms).day);
  const t = at(day, OPEN);
  return t > ms ? t : at(nextTradingDay(addDays(day, 1)), OPEN);
}

export function nextClose(ms: number): number {
  const day = nextTradingDay(ny(ms).day);
  const t = at(day, closeMin(day));
  if (t > ms) return t;
  const next = nextTradingDay(addDays(day, 1));
  return at(next, closeMin(next));
}

/** Weekday in New York, 1 = Monday to 5 = Friday. */
export const nyWeekday = (ms: number) => new Date(noon(ny(ms).day)).getUTCDay();

/** Closing times of the last `n` finished trading days, oldest first. */
export function pastCloses(ms: number, n: number): number[] {
  const out: number[] = [];
  let day = ny(ms).day;
  while (out.length < n) {
    if (tradingDay(day) && at(day, closeMin(day)) <= ms) out.push(at(day, closeMin(day)));
    day = addDays(day, -1);
  }
  return out.reverse();
}

/** The next stretch with at least one full day shut, or the one we are in (`inside`). */
export function longBreak(ms: number): { inside: boolean; closesAt: number; opensAt: number; days: number; holiday: boolean } {
  // Start from the last trading day that has already opened, so a break in progress is found first.
  let day = ny(ms).day;
  while (!tradingDay(day) || at(day, OPEN) > ms) day = addDays(day, -1);
  for (;;) {
    const back = nextTradingDay(addDays(day, 1));
    const days = Math.round((noon(back) - noon(day)) / DAY_MS) - 1;
    const closesAt = at(day, closeMin(day));
    if (days > 0) {
      let holiday = false;
      for (let i = 1; i <= days; i++) holiday ||= HOLIDAYS.has(addDays(day, i));
      return { inside: closesAt <= ms, closesAt, opensAt: at(back, OPEN), days, holiday };
    }
    day = back;
  }
}

export const SESSION_LABEL: Record<Session, string> = {
  open: "Market open",
  "pre-market": "Pre-market",
  "after-hours": "After hours",
  closed: "Market closed",
};

/** The market fields every agent answer carries. */
export function marketNow(ms = Date.now()) {
  const session = sessionAt(ms);
  const open = session === "open";
  return {
    marketClosed: !open,
    session,
    nextFlipInMin: Math.round(((open ? nextClose(ms) : nextOpen(ms)) - ms) / MIN_MS),
    /** Weekend and holiday window where the reference price stands still and Loan Guard uses its stricter trigger. */
    navFrozen: marketClosed(ms),
  };
}
