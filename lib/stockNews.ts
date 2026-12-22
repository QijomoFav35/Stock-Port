/**
 * Headlines about a company since a given moment. Finnhub when FINNHUB_API_KEY is set (free plan), otherwise
 * GDELT, a free public news index with no key. A source that
 * fails returns undefined, so a card never claims "no headline" when nobody could look.
 */
export type Headline = { id: string; title: string; site: string; url: string; at: number };

const cache = new Map<string, { at: number; v?: Headline[] }>();
let lastGdelt = 0;
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/[<>]/g, "").trim().slice(0, 160);
const host = (u: string) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

async function finnhub(ticker: string, key: string, since: number): Promise<Headline[]> {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const q = new URLSearchParams({ symbol: ticker, from: day(since), to: day(Date.now()) });
  const r = await fetch(`https://finnhub.io/api/v1/company-news?${q}`, { headers: { "X-Finnhub-Token": key }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!r.ok) throw new Error(`finnhub ${r.status}`);
  const j = (await r.json()) as { headline: string; source: string; url: string; datetime: number }[];
  return j.map((x) => ({ id: "", title: clean(x.headline), site: clean(x.source), url: x.url, at: x.datetime * 1000 }));
}

async function gdelt(name: string, since: number): Promise<Headline[]> {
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
    site: clean(x.domain),
    url: x.url,
    at: Date.parse(x.seendate.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z")),
  }));
}

/** Up to 6 headlines since `since` (unix ms) that name the company, newest first. */
export async function recentHeadlines(ticker: string, name: string, since: number): Promise<Headline[] | undefined> {
  const hit = cache.get(ticker);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v;
  const key = process.env.FINNHUB_API_KEY;
  const all = await (key ? finnhub(ticker, key, since) : gdelt(name, since)).catch((e) => {
    console.warn(`[insights] news for ${ticker}: ${(e as Error).message}`);
    return undefined;
  });
  if (!all) {
    cache.set(ticker, { at: Date.now() - 20 * 60_000 }); // ask again in 10 minutes
    return undefined;
  }
  const seen = new Set<string>();
  const about = new RegExp(`\\b(${name}|${ticker})\\b`, "i");
  const v = all
    .filter((h) => h.title && host(h.url) && h.at >= since && about.test(h.title))
    .sort((a, b) => b.at - a.at)
    .filter((h) => {
      const k = h.title.toLowerCase().slice(0, 50);
      return seen.has(k) ? false : (seen.add(k), true);
    })
    .slice(0, 6)
    .map((h, i) => ({ ...h, id: `news${i + 1}` }));
  cache.set(ticker, { at: Date.now(), v });
  return v;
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
