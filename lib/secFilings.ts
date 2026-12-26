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
const lists = new Map<string, { at: number; v: { cik: number; r: Recent } }>();
/** The company's list of filings, asked for once every 30 minutes. */
async function filingList(ticker: string): Promise<{ cik: number; r: Recent } | undefined> {
  const hit = lists.get(ticker);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v;
  const cik = await cikFor(ticker);
  if (!cik) return undefined;
  const r = ((await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)) as { filings: { recent: Recent } }).filings.recent;
  const v = { cik, r };
  lists.set(ticker, { at: Date.now(), v });
  return v;
}
const docUrl = (cik: number, r: Recent, i: number) => `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, "")}/${r.primaryDocument[i]}`;

const cache = new Map<string, { at: number; v: Filing[] }>();
/** Filings since `since` (unix ms) that can move a price, newest first. Routine forms are left out. */
export async function recentFilings(ticker: string, since: number): Promise<Filing[]> {
  const hit = cache.get(ticker);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v.filter((f) => f.at >= since);
  const list = await filingList(ticker);
  if (!list) return [];
  const { cik, r } = list;
  const out: Filing[] = [];
  for (let i = 0; i < r.form.length && out.length < 5; i++) {
    const at = Date.parse(r.acceptanceDateTime[i]);
    if (Date.now() - at > 8 * DAY) break;
    const form = r.form[i];
    const items = (r.items[i] ?? "").split(",").map((x) => ITEMS[x.trim()]).filter(Boolean);
    const what = /^8-K/.test(form) ? items.slice(0, 2).join(" and ") || "reported an event" : FORMS.find(([re]) => re.test(form))?.[1];
    if (!what) continue;
    const id = r.accessionNumber[i];
    out.push({ id, form, what, at, url: docUrl(cik, r, i) });
  }
  cache.set(ticker, { at: Date.now(), v: out });
  return out.filter((f) => f.at >= since);
}

/** Sentences about people coming and going. The rest of such a filing is mostly pay. */
const PEOPLE = /\b(resign|reinstat|appoint|interim|retire|terminat|step(s|ped)? down|depart|successor)/i;
export function leadershipText(html: string): string {
  const plain = html
    .replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ");
  const from = plain.search(/Item\s*5\.02/i);
  if (from < 0) return "";
  const rest = plain.slice(from).replace(/^.*?Compensatory Arrangements of Certain Officers\.?/i, "");
  const part = rest.slice(0, rest.search(/Item\s*\d\.\d\d|SIGNATURE/) >>> 0);
  let out = "";
  for (const s of part.split(/(?<!\b(?:Mr|Ms|Mrs|Dr|Inc|Corp|Co|Jr|Sr|[A-Z]))\.\s+(?=[A-Z(])/)) if (PEOPLE.test(s) && out.length + s.length < 1200) out += `${out ? " " : ""}${s.trim().replace(/\.$/, "")}.`;
  return out;
}

const leads = new Map<string, { at: number; v: { at: number; text: string; url: string }[] }>();
/**
 * Who came and went at the top in the last 120 days, from the company's own 8-K filings (item 5.02), oldest first.
 * News alone goes stale: an executive who left may be back. Throws when the SEC can't be read.
 */
export async function leadershipChanges(ticker: string): Promise<{ at: number; text: string; url: string }[]> {
  const hit = leads.get(ticker);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.v;
  const list = await filingList(ticker);
  if (!list) return [];
  const { cik, r } = list;
  const v: { at: number; text: string; url: string }[] = [];
  for (let i = 0; i < r.form.length && v.length < 5; i++) {
    const at = Date.parse(r.acceptanceDateTime[i]);
    if (Date.now() - at > 120 * DAY) break;
    if (!/^8-K/.test(r.form[i]) || !(r.items[i] ?? "").split(",").some((x) => x.trim() === "5.02")) continue;
    const url = docUrl(cik, r, i);
    const doc = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!doc.ok) throw new Error(`sec ${doc.status}`);
    const text = leadershipText(await doc.text());
    if (text) v.unshift({ at, text, url });
  }
  leads.set(ticker, { at: Date.now(), v });
  return v;
}

/** Lines that show the other side of growth: what it costs and what is owed. The first name a company uses counts. */
const EXTRA: [what: string, tags: string[]][] = [
  ["Cost of revenue", ["CostOfRevenue", "CostOfGoodsAndServicesSold"]],
  ["Operating expenses", ["OperatingExpenses"]],
  ["Research and development spending", ["ResearchAndDevelopmentExpense"]],
  ["Inventory", ["InventoryNet"]],
  ["Long-term debt", ["LongTermDebtNoncurrent", "LongTermDebt"]],
];

type Fact = { start?: string; end: string; val: number; filed: string };
const span = (f: Fact) => (f.start ? (Date.parse(f.end) - Date.parse(f.start)) / DAY : 0);
const isQuarter = (f: Fact) => !f.start || (span(f) >= 80 && span(f) <= 100);
const isYear = (f: Fact) => !f.start || (span(f) >= 350 && span(f) <= 380);
/** Quarterly and yearly figures of one line of the accounts, newest first. Without a start it is a balance on one day, such as debt. */
async function quarters(cik: number, tag: string): Promise<Fact[]> {
  const r = await fetch(`https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10, "0")}/us-gaap/${tag}.json`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (r.status === 404) return []; // the company doesn't use this line
  if (!r.ok) throw new Error(`sec ${r.status}`);
  const all = ((await r.json()) as { units: { USD?: Fact[] } }).units.USD ?? [];
  return all.filter((f) => isQuarter(f) || isYear(f)).sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
}

export type Results = { end: number; /** The figures are for a full year: companies don't file their last quarter on its own. */ year?: boolean; revenue?: [now: number, yearAgo?: number]; profit?: [now: number, yearAgo?: number]; /** Only lines with a figure for the year before. */ extra?: { what: string; v: [now: number, yearAgo: number] }[]; url: string };
const resultsCache = new Map<string, { at: number; v?: Results }>();
/** Revenue, net income, costs, inventory and debt of the last reported quarter and the same quarter a year before, from the company's own SEC filings. */
export async function lastResults(ticker: string): Promise<Results | undefined> {
  const hit = resultsCache.get(ticker);
  if (hit && Date.now() - hit.at < DAY / 2) return hit.v;
  const cik = await cikFor(ticker);
  if (!cik) return undefined;
  const all = await Promise.all(["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "NetIncomeLoss"].map((t) => quarters(cik, t)));
  const newest = (is: (f: Fact) => boolean) => all.flatMap((x) => x.filter(is).slice(0, 1).map((f) => f.end)).sort().at(-1) ?? "";
  const year = newest(isYear) > newest(isQuarter);
  const mine = (x: Fact[]) => x.filter(year ? isYear : isQuarter);
  const [a, b, net] = all.map(mine);
  const before = (list: Fact[]) => list.find((f) => Math.abs(Date.parse(list[0].end) - Date.parse(f.end) - 364 * DAY) < 12 * DAY)?.val;
  // Companies use one of two lines for revenue. When both are current, the larger is the total.
  const rev = [a, b].filter((x) => x.length).sort((x, y) => y[0].end.localeCompare(x[0].end) || y[0].val - x[0].val)[0];
  const end = [rev, net].flatMap((x) => (x?.length ? [x[0].end] : [])).sort().at(-1);
  const fresh = end && Date.now() - Date.parse(end) < 150 * DAY; // an older quarter no longer describes the company
  const pick = (x?: Fact[]): [number, number?] | undefined => (x?.length && x[0].end === end ? [x[0].val, before(x)] : undefined);
  const extra: NonNullable<Results["extra"]> = [];
  if (fresh)
    for (const [what, tags] of EXTRA)
      for (const tag of tags) {
        const [now, then] = pick(mine(await quarters(cik, tag).catch(() => []))) ?? [];
        // A small change says nothing, and a line below zero reads the wrong way round.
        if (now === undefined || !then || now <= 0 || then <= 0 || Math.abs(now / then - 1) < 0.05) continue;
        extra.push({ what, v: [now, then] });
        break;
      }
  const v = fresh ? { end: Date.parse(end), ...(year ? { year } : {}), revenue: pick(rev), profit: pick(net), extra, url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-Q` } : undefined;
  resultsCache.set(ticker, { at: Date.now(), v });
  return v;
}
