import { NextResponse, type NextRequest } from "next/server";
import { GEO_HEADER, clientIp, countryNow, geoSource, isReadingPage, isTradingBlocked, resolveCountry } from "@/lib/geo";
import { hit, limitFor } from "@/lib/rateLimit";
import { MAX_BODY } from "@/lib/readJson";
import { UNIVERSE } from "@/lib/baskets";

/**
 * US / sanctioned-country trade block.
 * - Finds the visitor's country (see lib/geo.ts) and passes it on in GEO_HEADER, replacing any
 *   value the browser sent, so pages and API routes can trust it.
 * - /api/swap*: 451 Unavailable For Legal Reasons.
 * - Every other route stays reachable (/, /stats, diary) but gets an
 *   `x-geo-blocked` header and a readable cookie so the UI can disable trading.
 */
const STOCKS = new Set<string>(UNIVERSE.map((s) => s.toLowerCase()));

/** /stocks/NVDA and /stocks/NVDAc go to /stocks/nvdac. Anything else we don't list is a 404 here, before a page is made and kept. */
function stockAddress(req: NextRequest) {
  const [, , raw, ...rest] = req.nextUrl.pathname.split("/");
  const s = raw.toLowerCase();
  if (STOCKS.has(raw)) return undefined;
  const known = STOCKS.has(s) ? s : STOCKS.has(`${s}c`) ? `${s}c` : undefined;
  const url = req.nextUrl.clone();
  url.pathname = known ? ["/stocks", known, ...rest].join("/") : "/404";
  return known ? NextResponse.redirect(url, 308) : NextResponse.rewrite(url, { status: 404 });
}

export async function middleware(req: NextRequest) {
  // Rate limit every API route per IP before doing any other work (lib/rateLimit.ts has the numbers).
  const limit = limitFor(req.nextUrl.pathname);
  if (limit) {
    const wait = hit(clientIp(req.headers) ?? "unknown", limit.prefix, limit.perMinute);
    if (wait > 0) {
      return NextResponse.json(
        { error: "rate_limited", message: "Too many requests. Please wait a moment and try again." },
        { status: 429, headers: { "retry-after": String(wait) } },
      );
    }
  }

  // Giant messages are turned away before anything reads them. Routes also stop reading at the same limit.
  if (limit && Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });

  const { pathname } = req.nextUrl;
  // An AI agent that asks for Markdown gets its guide instead of the page. Browsers never ask for it.
  if (pathname === "/agents" && /\btext\/markdown\b/i.test(req.headers.get("accept") ?? "")) {
    const guide = NextResponse.rewrite(new URL("/AGENTS.md", req.url));
    guide.headers.append("vary", "Accept");
    // Same address as the page, so it is never kept and shown to a person.
    guide.headers.set("cache-control", "private, no-store");
    return guide;
  }
  if (/^\/stocks\/[^/]/.test(pathname)) {
    const other = stockAddress(req);
    if (other) return other;
  }
  // Pages that are only for reading don't wait for the country lookup. Unknown still counts as blocked everywhere.
  const reading = geoSource() === "ipinfo" && isReadingPage(pathname);
  const country = (reading ? countryNow(req.headers) : await resolveCountry(req.headers)) ?? "";
  const blocked = isTradingBlocked(country);

  if (blocked && pathname.startsWith("/api/swap")) {
    return NextResponse.json(
      {
        error: "geo_blocked",
        message:
          "Tokenized stocks are not available to persons in the United States or in restricted jurisdictions.",
      },
      { status: 451, headers: { "x-geo-blocked": "1" } },
    );
  }

  const headers = new Headers(req.headers);
  headers.set(GEO_HEADER, country);
  const res = NextResponse.next({ request: { headers } });
  if (reading && !country) return res;
  res.headers.set("x-geo-blocked", blocked ? "1" : "0");
  res.cookies.set("sp_geo_blocked", blocked ? "1" : "0", { path: "/", sameSite: "lax" });
  return res;
}

export const config = {
  // Run on everything except static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico)$).*)"],
};
