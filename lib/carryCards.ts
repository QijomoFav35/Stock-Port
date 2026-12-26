/**
 * Keeps the last good cards up while newer ones are being prepared, so a visitor never meets an empty section after a
 * deploy, a restart or the start of a new trading day. A kept card says when it is from and goes after 36 hours.
 */
import type { ReadCard } from "@/lib/readCards";
import { staleClaim } from "./reportDates.ts";

export const CARRY_MS = 36 * 3600_000;
const NY = "America/New_York";
const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { timeZone: NY });

/** A card from an earlier day no longer says "today", and older trade totals say when they were counted. */
export function dated(c: ReadCard, now: number): ReadCard {
  if (!c.at) return c;
  if (c.kind === "flow") {
    if (now - c.at < 3600_000 || c.tag.includes(", as of ")) return c;
    const t = new Date(c.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: NY });
    return { ...c, tag: `${c.tag}, as of ${t} ET` };
  }
  if (dayOf(c.at) === dayOf(now)) return c;
  const on = `on ${new Date(c.at).toLocaleDateString("en-US", { weekday: "long", timeZone: NY })}`;
  const fix = (s: string) => s.replace(/\b(?:today|intraday)\b(?!['\u2019])/g, on);
  return { ...c, tag: fix(c.tag), headline: fix(c.headline), line: fix(c.line), share: fix(c.share) };
}

/**
 * The new cards plus the kept ones they don't replace yet.
 * `moves`: today's move per ticker, undefined while prices are still being read. `agent`: the loan scan has finished.
 */
export function carry(prev: ReadCard[], next: ReadCard[], now: number, has: { moves?: Record<string, number>; agent: boolean; /** The US market is trading right now. */ live?: boolean; /** Base trades have been read. */ flow?: boolean }): ReadCard[] {
  const kinds = new Set(next.map((c) => c.kind));
  const kept = prev.filter((c) => {
    if (kinds.has(c.kind) || !c.at || now - c.at > CARRY_MS) return false;
    if ((c.kind === "market" || c.kind === "why") && !c.checked) return false; // from before the fact check
    if (staleClaim(`${c.headline}. ${c.line}`, now)) return false; // its event has passed: not shown, so not shared either
    // Once a new session trades, the last one is history: it no longer stands above what is happening now.
    if (has.live && (c.kind === "market" || c.kind === "why") && (/ on \w+day$/.test(c.tag) || dayOf(c.at) !== dayOf(now))) return false;
    if (c.kind === "onchain") return !has.flow && now - c.at < 3600_000;
    if (c.kind === "market" || c.kind === "flow") return true;
    if (c.kind === "hint") return !has.moves && dayOf(c.at) === dayOf(now);
    if (c.kind === "risk") return !has.agent && now - c.at < 6 * 3600_000;
    if (c.kind !== "why") return false; // prices before the open, closures and the like are only true right now
    // From an earlier day it is labelled so. From today it goes when the stock no longer moves that way.
    const d = has.moves?.[c.id.replace(/^why-/, "").toUpperCase()];
    return !has.moves || dayOf(c.at) !== dayOf(now) || (d !== undefined && Math.abs(d) >= 0.01 && d > 0 === (c.tone === "green"));
  });
  if (!kept.length) return next;
  return [...next, ...kept.map((c) => dated(c, now))];
}
