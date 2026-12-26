/**
 * News about a company or the market, for the "why" behind a move. Sources, first one that finds something wins:
 *  1. Tavily (TAVILY_API_KEY, free plan: 1,000 searches a month). First only in the newsrooms the fact check trusts
 *     (lib/newsSites.ts), then everywhere when those have fewer than two dated articles.
 *  2. Groq's built-in web search, with the GROQ_API_KEY the terminal already uses.
 *  3. Finnhub (FINNHUB_API_KEY), then GDELT, a free index with no key. Headlines only.
 * Google Search through Gemini isn't used: its terms allow showing results only to the person who asked.
 * NEWS_SEARCH_MAX caps searches a day for the whole site (default 30, which stays inside Tavily's free plan).
 * Found articles are kept, so a retry or a restart doesn't use up another search.
 */
import { note } from "@/lib/insightLog";
import { spend } from "@/lib/dailyCap";
import { recall, remember } from "@/lib/keep";
import { KNOWN_SITES, trusted } from "@/lib/newsSites";
import { dateInUrl } from "@/lib/reportDates";

export type Article = { id: string; title: string; text: string; site: string; url: string; at?: number };
export type Topic = { query: string; ticker?: string; names: string[]; since: number; /** A daily allowance of its own, so it can't use up the insights'. */ cap?: { name: string; max: number }; /** Articles found less than `ms` ago for the same key are used again. */ keep?: { key: string; ms: number } };

let lastGdelt = 0;
const clean = (s: string, max = 160) => s.replace(/<[^>]*>/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const host = (u: string) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function tavily(t: Topic, key: string, sites?: string[]): Promise<Article[]> {
  const r = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query: t.query, topic: "news", search_depth: "basic", max_results: 10, start_date: iso(t.since), ...(sites ? { include_domains: sites } : {}) }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text().catch(() => "")).slice(0, 120)}`);
  const j = (await r.json()) as { results?: { title: string; url: string; content: string; published_date?: string }[] };
  return (j.results ?? []).map((x) => ({ id: "", title: clean(x.title), text: clean(x.content ?? "", 700), site: host(x.url), url: x.url, at: x.published_date ? Date.parse(x.published_date) || undefined : undefined }));
}

type GroqHit = { title?: string; url?: string; content?: string };
/** Only pages the search tool really opened count, never a link the model wrote itself. */
async function groqSearch(t: Topic, key: string): Promise<Article[]> {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: "openai/gpt-oss-20b",
      reasoning_effort: "low",
      max_completion_tokens: 1200,
      tool_choice: "required",
      tools: [{ type: "browser_search" }],
      messages: [{ role: "user", content: `${t.query} Today is ${new Date().toDateString()}. Search recent financial news once and list the reasons reported, in short plain sentences.` }],
    }),
    signal: AbortSignal.timeout(45_000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text().catch(() => "")).slice(0, 160)}`);
  const j = (await r.json()) as { choices?: { message?: { executed_tools?: { search_results?: { results?: GroqHit[] }; browser_results?: GroqHit[] }[] } }[] };
  const hits = (j.choices?.[0]?.message?.executed_tools ?? []).flatMap((x) => [...(x.search_results?.results ?? []), ...(x.browser_results ?? [])]);
  return hits.flatMap((x) => (x.url && x.title ? [{ id: "", title: clean(x.title), text: clean(x.content ?? "", 700), site: host(x.url), url: x.url }] : []));
}

async function finnhub(ticker: string, key: string, since: number): Promise<Article[]> {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const q = new URLSearchParams({ symbol: ticker, from: day(since), to: day(Date.now()) });
  const r = await fetch(`https://finnhub.io/api/v1/company-news?${q}`, { headers: { "X-Finnhub-Token": key }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!r.ok) throw new Error(`finnhub ${r.status}`);
  const j = (await r.json()) as { headline: string; summary?: string; source: string; url: string; datetime: number }[];
  return j.map((x) => ({ id: "", title: clean(x.headline), text: clean(x.summary ?? "", 500), site: clean(x.source), url: x.url, at: x.datetime * 1000 }));
}

async function gdelt(name: string, since: number): Promise<Article[]> {
  // Their limit is one request every 5 seconds.
  const wait = lastGdelt + 6000 - Date.now();
  lastGdelt = Math.max(Date.now(), lastGdelt + 6000);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const q = new URLSearchParams({ query: `"${name}" (stock OR shares) sourcelang:english`, mode: "artlist", format: "json", timespan: `${Math.max(1, Math.ceil((Date.now() - since) / 3600_000))}h`, maxrecords: "25", sort: "hybridrel" });
  const r = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?${q}`, { signal: AbortSignal.timeout(9000), cache: "no-store" });
  if (!r.ok) throw new Error(`gdelt ${r.status}`);
  const j = (await r.json()) as { articles?: { title: string; url: string; domain: string; seendate: string }[] };
  return (j.articles ?? []).map((x) => ({
    id: "",
    title: clean(x.title),
    text: "",
    site: clean(x.domain),
    url: x.url,
    at: Date.parse(x.seendate.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z")),
  }));
}

type Found = { from: string; list: Article[] };
const NEWSROOMS = "Tavily newsrooms";

/** Up to 6 articles on the topic since `since`. An empty list means the search ran and found nothing useful. */
export async function findArticles(t: Topic, log: string): Promise<Found> {
  const key = t.keep && `stockport:news:v1:${t.keep.key}`;
  const kept = key ? await recall<Found & { at: number }>(key) : undefined;
  if (kept?.list?.length && Date.now() - kept.at < t.keep!.ms) {
    const list = kept.list.filter((a) => !a.at || a.at >= t.since);
    if (list.length) return { from: kept.from, list };
  }
  const found = await search(t, log);
  if (key && found.list.length) await remember(key, { ...found, at: Date.now() }, Math.ceil(t.keep!.ms / 1000));
  return found;
}

/** Enough for the fact check on its own: a known newsroom, with a date. */
const proves = (a: Article) => !!a.at && trusted(host(a.url));

async function search(t: Topic, log: string): Promise<Found> {
  const { TAVILY_API_KEY, GROQ_API_KEY, FINNHUB_API_KEY } = process.env;
  const sources: [string, (() => Promise<Article[]>) | undefined][] = [
    [NEWSROOMS, TAVILY_API_KEY ? () => tavily(t, TAVILY_API_KEY, KNOWN_SITES) : undefined],
    ["Tavily", TAVILY_API_KEY ? () => tavily(t, TAVILY_API_KEY) : undefined],
    ["Groq search", GROQ_API_KEY ? () => groqSearch(t, GROQ_API_KEY) : undefined],
    ["Finnhub", FINNHUB_API_KEY && t.ticker ? () => finnhub(t.ticker!, FINNHUB_API_KEY, t.since) : undefined],
    ["GDELT", t.ticker ? () => gdelt(t.names[0], t.since) : undefined],
  ];
  const about = new RegExp(`(^|\\W)(${t.names.map((n) => n.replace(/[^\w ]/g, "")).join("|")})(\\W|$)`, "i");
  let got: Article[] = [];
  let spent = false;
  for (const [from, read] of sources) {
    const counted = from === NEWSROOMS || from === "Tavily" || from === "Groq search";
    if (!read || (counted && spent)) continue;
    if (counted && !(await spend(t.cap?.name ?? "news", t.cap?.max ?? Number(process.env.NEWS_SEARCH_MAX ?? 30)))) {
      note(`${log}: today's news searches are used up`);
      spent = true;
      continue;
    }
    try {
      const seen = new Set<string>();
      const more = (await read())
        .map((a) => ({ ...a, at: a.at ?? dateInUrl(a.url) }))
        .filter((a) => a.title && host(a.url) && (!a.at || a.at >= t.since) && (!t.names.length || about.test(`${a.title} ${a.text}`)));
      const list = [...got, ...more]
        .filter((a) => {
          const k = a.title.toLowerCase().slice(0, 45);
          return seen.has(k) ? false : (seen.add(k), true);
        })
        .sort((a, b) => Number(proves(b)) - Number(proves(a)))
        .slice(0, 6)
        .map((a, i) => ({ ...a, id: `news${i + 1}` }));
      note(`${log}: ${list.length} articles from ${from}`);
      got = list;
      // One newsroom alone gives one side of the story. Then the wider search adds to it.
      if (from === NEWSROOMS ? list.filter(proves).length >= 2 : list.length) return { from, list };
    } catch (e) {
      note(`${log}: ${from} failed: ${(e as Error).message}`);
    }
  }
  return { from: got.length ? NEWSROOMS : "", list: got };
}

let fed: { at: number; v: { at: number; url: string }[] } | undefined;
/** The Federal Reserve's latest interest rate statement since `since`, from its own press feed. */
export async function fedStatement(since: number): Promise<{ at: number; url: string } | undefined> {
  if (!fed || Date.now() - fed.at > 30 * 60_000) {
    const r = await fetch("https://www.federalreserve.gov/feeds/press_monetary.xml", { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!r.ok) throw new Error(`fed ${r.status}`);
    const items = (await r.text()).split("<item>").slice(1);
    const pick = (x: string, tag: string) => (x.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([^\\]<]+)`))?.[1] ?? "").trim();
    fed = {
      at: Date.now(),
      v: items
        .filter((x) => /issues FOMC statement/i.test(pick(x, "title")))
        .map((x) => ({ at: Date.parse(pick(x, "pubDate")), url: pick(x, "link") }))
        .filter((x) => host(x.url).endsWith("federalreserve.gov")),
    };
  }
  return fed.v.find((x) => x.at >= since);
}
