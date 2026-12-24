/**
 * Geo rules for trading. Coinbase tokenized stocks are "only available to persons in
 * eligible jurisdictions outside of the U.S." (docs.base.org/sdks/tokenized-stocks/overview).
 *
 * Choice (flag for review): we also block US territories and OFAC comprehensively
 * sanctioned countries. Region-level sanctions (Crimea, DNR, LNR) cannot be detected
 * from a country code alone.
 *
 * Works on any host. middleware.ts finds the visitor's country once per request and writes it
 * to GEO_HEADER (overwriting anything the browser sent), so pages and API routes read only that.
 * GEO_SOURCE picks how the country is found:
 *   vercel     – Vercel's x-vercel-ip-country header (default on Vercel)
 *   cloudflare – Cloudflare's cf-ipcountry header (a Cloudflare-proxied custom domain)
 *   ipinfo     – look up the visitor IP with ipinfo.io Lite (needs IPINFO_TOKEN; default elsewhere, e.g. Render)
 */
export const BLOCKED_COUNTRIES = new Set([
  // United States + territories
  "US", "PR", "GU", "VI", "AS", "MP", "UM",
  // United Kingdom: the footer and /privacy promise it
  "GB",
  // OFAC comprehensive sanctions
  "CU", "IR", "KP", "SY",
]);

/** Internal header set by middleware.ts only. Never trust a browser-supplied value. */
export const GEO_HEADER = "x-sp-country";

type GeoSource = "vercel" | "cloudflare" | "ipinfo";

export function geoSource(): GeoSource {
  const s = process.env.GEO_SOURCE;
  if (s === "vercel" || s === "cloudflare" || s === "ipinfo") return s;
  return process.env.VERCEL ? "vercel" : process.env.IPINFO_TOKEN ? "ipinfo" : "cloudflare";
}

/**
 * Visitor IP as seen by the host's proxy.
 * A visitor can send any of these headers themselves. Only a header that the host's proxy overwrites is safe,
 * so set CLIENT_IP_HEADER to that one header (for example cf-connecting-ip) and nothing else is read.
 * docs/LAUNCH.md has a one-line test that a faked header doesn't change your country.
 */
export function clientIp(h: Headers): string | undefined {
  const only = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  if (only) return h.get(only)?.split(",")[0]?.trim() || undefined;
  if (geoSource() === "cloudflare") return h.get("cf-connecting-ip") ?? undefined;
  // Anyone can send x-forwarded-for, cf-connecting-ip or x-real-ip themselves. The host's proxy appends the address
  // it actually saw to the END of x-forwarded-for, so only the last entry is trusted.
  const xff = h.get("x-forwarded-for")?.split(",").map((x) => x.trim()).filter(Boolean);
  return xff?.length ? xff[xff.length - 1] : undefined;
}

const cache = new Map<string, { country: string; at: number }>();
const CACHE_MS = 6 * 3600 * 1000;

const known = (ip: string) => {
  const hit = cache.get(ip);
  return hit && Date.now() - hit.at < CACHE_MS ? hit.country : undefined;
};
/** One question per address at a time, however many requests a page sends. */
const asking = new Map<string, Promise<string | undefined>>();
function lookupIpinfo(ip: string): Promise<string | undefined> {
  const hit = known(ip);
  if (hit) return Promise.resolve(hit);
  let p = asking.get(ip);
  if (!p) {
    p = askIpinfo(ip).finally(() => asking.delete(ip));
    asking.set(ip, p);
  }
  return p;
}

async function askIpinfo(ip: string): Promise<string | undefined> {
  const token = process.env.IPINFO_TOKEN;
  if (!token) return undefined;
  try {
    const res = await fetch(`https://api.ipinfo.io/lite/${encodeURIComponent(ip)}?token=${token}`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return undefined;
    const body = (await res.json()) as { country_code?: string };
    const country = body.country_code?.toUpperCase();
    if (country) {
      if (cache.size > 10_000) cache.clear();
      cache.set(ip, { country, at: Date.now() });
    }
    return country;
  } catch {
    return undefined;
  }
}

/** Country code for this request, or undefined if it can't be determined. */
export async function resolveCountry(h: Headers): Promise<string | undefined> {
  const source = geoSource();
  if (source === "vercel") return h.get("x-vercel-ip-country")?.toUpperCase() || undefined;
  if (source === "cloudflare") return h.get("cf-ipcountry")?.toUpperCase() || undefined;
  const ip = clientIp(h);
  return ip ? lookupIpinfo(ip) : undefined;
}

/**
 * Pages that are only for reading, or that ask /api/geo themselves. They don't wait for the country: the question is sent,
 * and its answer is ready for the next page. A page that reads GEO_HEADER must NEVER be on this list.
 */
const READING = /^\/(?:|markets|insights|docs|learn(?:\/.*)?|risks|next|terms|privacy|stats|stocks\/[^/]+|agent|agents|communities(?:\/.*)?|trade\/.*|read\/.*|share(?:\/.*)?|dashboard(?:\/activity)?|protect)$/;
export const isReadingPage = (path: string) => READING.test(path);

/** The country if it is known without waiting. Otherwise it is looked up in the background. */
export function countryNow(h: Headers): string | undefined {
  if (geoSource() !== "ipinfo") return undefined;
  const ip = clientIp(h);
  if (!ip) return undefined;
  const c = known(ip);
  if (!c) void lookupIpinfo(ip);
  return c;
}

/**
 * Returns true when trading must be blocked for this country.
 * Fails closed in production when the country is unknown ("XX"/"T1" from Cloudflare count as unknown).
 */
export function isTradingBlocked(country: string | null | undefined): boolean {
  const override = process.env.GEO_OVERRIDE_COUNTRY; // local testing only
  let c = (override || country || "").toUpperCase();
  if (c === "XX" || c === "T1") c = ""; // Cloudflare: unknown / Tor
  if (!c) return process.env.NODE_ENV === "production";
  return BLOCKED_COUNTRIES.has(c);
}

/** Perps are also off where Veranta's own terms bar residents, on top of the countries above. */
const PERPS_ALSO_BLOCKED = new Set(["RU", "BY"]);
export const isPerpsBlocked = (country: string | null | undefined) => isTradingBlocked(country) || PERPS_ALSO_BLOCKED.has((process.env.GEO_OVERRIDE_COUNTRY || country || "").toUpperCase());
