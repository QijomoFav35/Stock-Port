/**
 * A company's newest SEC filings, from the SEC's own free data feed (data.sec.gov). No key. Their rules: at most 10
 * requests a second and a contact in the User-Agent. We ask once per company every 30 minutes.
 */
const UA = "Stock Port support@stockport.pro";
const DAY = 86_400_000;

export type Filing = { id: string; form: string; what: string; at: number; url: string };

/** 8-K item numbers in plain words. */
const ITEMS: Record<string, string> = {
  "1.01": "signed a major agreement",
  "1.02": "ended a major agreement",
  "2.01": "completed an acquisition or sale",
  "2.02": "reported results",
  "2.03": "took on new debt",
  "2.05": "announced exit or restructuring costs",
  "2.06": "wrote down assets",
  "3.02": "sold unregistered shares",
  "4.02": "said earlier financials can't be relied on",
  "5.02": "changed a director or top executive",
  "5.07": "published shareholder vote results",
  "7.01": "shared new information with investors",
  "8.01": "reported another event",
};
const FORMS: [RegExp, string][] = [
  [/^10-Q/, "filed its quarterly report"],
  [/^10-K/, "filed its annual report"],
  [/^(SC|SCHEDULE) 13[DG]/, "had a large shareholder report its stake"],
  [/^(S-1|S-3|424B)/, "filed to sell securities"],
  [/^144$/, "had an insider give notice of a planned share sale"],
];

const get = async (url: string) => {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(6000), cache: "no-store" });
  if (!r.ok) throw new Error(`sec ${r.status}`);
  return r.json();
};

let tickers: { at: number; map: Map<string, number> } | undefined;
async function cikFor(ticker: string): Promise<number | undefined> {
  if (!tickers || Date.now() - tickers.at > DAY) {
    const j = (await get("https://www.sec.gov/files/company_tickers.json")) as Record<string, { cik_str: number; ticker: string }>;
    tickers = { at: Date.now(), map: new Map(Object.values(j).map((x) => [x.ticker.toUpperCase(), x.cik_str])) };
  }
  return tickers.map.get(ticker.toUpperCase());
}

type Recent = { accessionNumber: string[]; form: string[]; items: string[]; acceptanceDateTime: string[]; primaryDocument: string[] };

const cache = new Map<string, { at: number; v: Filing[] }>();
/** Filings since `since` (unix ms) that can move a price, newest first. Routine forms are left out. */
export async function recentFilings(ticker: string, since: number): Promise<Filing[]> {
  const hit = cache.get(ticker);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v.filter((f) => f.at >= since);
  const cik = await cikFor(ticker);
  if (!cik) return [];
  const r = ((await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)) as { filings: { recent: Recent } }).filings.recent;
  const out: Filing[] = [];
  for (let i = 0; i < r.form.length && out.length < 5; i++) {
    const at = Date.parse(r.acceptanceDateTime[i]);
    if (Date.now() - at > 8 * DAY) break;
    const form = r.form[i];
    const items = (r.items[i] ?? "").split(",").map((x) => ITEMS[x.trim()]).filter(Boolean);
    const what = /^8-K/.test(form) ? items.slice(0, 2).join(" and ") || "reported an event" : FORMS.find(([re]) => re.test(form))?.[1];
    if (!what) continue;
    const id = r.accessionNumber[i];
    out.push({ id, form, what, at, url: `https://www.sec.gov/Archives/edgar/data/${cik}/${id.replace(/-/g, "")}/${r.primaryDocument[i]}` });
  }
  cache.set(ticker, { at: Date.now(), v: out });
  return out.filter((f) => f.at >= since);
}

type Fact = { start?: string; end: string; val: number; filed: string };
/** Quarterly figures of one line of the accounts, newest first. */
async function quarters(cik: number, tag: string): Promise<Fact[]> {
  const r = await fetch(`https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10, "0")}/us-gaap/${tag}.json`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (r.status === 404) return []; // the company doesn't use this line
  if (!r.ok) throw new Error(`sec ${r.status}`);
  const all = ((await r.json()) as { units: { USD?: Fact[] } }).units.USD ?? [];
  const days = (f: Fact) => (Date.parse(f.end) - Date.parse(f.start ?? f.end)) / DAY;
  return all.filter((f) => days(f) >= 80 && days(f) <= 100).sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
}

export type Results = { end: number; revenue?: [now: number, yearAgo?: number]; profit?: [now: number, yearAgo?: number]; url: string };
const resultsCache = new Map<string, { at: number; v?: Results }>();
/** Revenue and net income of the last reported quarter and the same quarter a year before, from the company's own SEC filings. */
export async function lastResults(ticker: string): Promise<Results | undefined> {
  const hit = resultsCache.get(ticker);
  if (hit && Date.now() - hit.at < DAY / 2) return hit.v;
  const cik = await cikFor(ticker);
  if (!cik) return undefined;
  const [a, b, net] = await Promise.all(["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "NetIncomeLoss"].map((t) => quarters(cik, t)));
  const before = (list: Fact[]) => list.find((f) => Math.abs(Date.parse(list[0].end) - Date.parse(f.end) - 364 * DAY) < 12 * DAY)?.val;
  // Companies use one of two lines for revenue. When both are current, the larger is the total.
  const rev = [a, b].filter((x) => x.length).sort((x, y) => y[0].end.localeCompare(x[0].end) || y[0].val - x[0].val)[0];
  const end = [rev, net].flatMap((x) => (x?.length ? [x[0].end] : [])).sort().at(-1);
  const fresh = end && Date.now() - Date.parse(end) < 150 * DAY; // an older quarter no longer describes the company
  const pick = (x?: Fact[]): [number, number?] | undefined => (x?.length && x[0].end === end ? [x[0].val, before(x)] : undefined);
  const v = fresh ? { end: Date.parse(end), revenue: pick(rev), profit: pick(net), url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-Q` } : undefined;
  resultsCache.set(ticker, { at: Date.now(), v });
  return v;
}
