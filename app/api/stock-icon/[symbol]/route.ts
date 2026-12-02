/**
 * GET /api/stock-icon/TSLAc: the stock's logo, served from this site.
 * Coinbase's icon host does not reliably load when embedded on other sites, so the server fetches it once,
 * keeps it in memory and serves it with a long cache. Coinbase's icon URL from the Tokenized Stocks API is
 * tried first, then a public logo source by ticker. The file type is read from the bytes (PNG, JPEG, WebP, GIF),
 * because the icon host can label images as generic binary data. SVG is never served.
 */
import { NextResponse } from "next/server";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";

export const dynamic = "force-dynamic";

type Icon = { body: ArrayBuffer; type: string };
const g = globalThis as unknown as { __icons?: Map<string, Icon | null>; __iconWait?: Map<string, Promise<Icon | null>> };
const icons = (g.__icons ??= new Map());
const inflight = (g.__iconWait ??= new Map());

const ALLOWED_HOSTS = ["coinbase.com", "financialmodelingprep.com"];
const MAX_BYTES = 512_000;

function allowed(u: string) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && ALLOWED_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith("." + h));
  } catch {
    return false;
  }
}

/** Image type from the first bytes of the file, or null when it isn't a raster image we serve. */
function sniff(buf: ArrayBuffer): string | null {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return "image/webp";
  return null;
}

async function fetchImage(url: string): Promise<Icon | null> {
  if (!allowed(url)) return null;
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: "image/avif,image/webp,image/png,image/*;q=0.8,*/*;q=0.5", "user-agent": "Mozilla/5.0 (compatible; StockPort/1.0)" },
      cache: "no-store",
    });
    if (!r.ok) return null;
    const body = await r.arrayBuffer();
    if (body.byteLength === 0 || body.byteLength > MAX_BYTES) return null;
    const type = sniff(body);
    return type ? { body, type } : null;
  } catch {
    return null;
  }
}

async function load(symbol: string): Promise<Icon | null> {
  let iconUrl: string | undefined;
  try {
    iconUrl = (await listTokenizedStocks()).find((x) => x.symbol === symbol)?.icon_url;
  } catch {
    iconUrl = undefined;
  }
  const ticker = symbol.replace(/c$/, "").toUpperCase();
  const sources = [iconUrl, `https://financialmodelingprep.com/image-stock/${encodeURIComponent(ticker)}.png`].filter(Boolean) as string[];
  for (const src of sources) {
    const hit = await fetchImage(src);
    if (hit) return hit;
  }
  return null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  if (!/^[A-Za-z0-9.]{1,16}$/.test(symbol)) return new NextResponse(null, { status: 404 });
  let hit = icons.get(symbol);
  if (hit === undefined) {
    // Many visitors at once share one fetch per logo instead of each starting their own.
    let wait = inflight.get(symbol);
    if (!wait) {
      wait = load(symbol).finally(() => inflight.delete(symbol));
      inflight.set(symbol, wait);
    }
    hit = await wait;
    icons.set(symbol, hit);
    // Remember failures only briefly, so a hiccup doesn't hide a logo for long.
    if (!hit) setTimeout(() => icons.delete(symbol), 2 * 60_000);
  }
  if (!hit) return new NextResponse(null, { status: 404, headers: { "cache-control": "public, max-age=60" } });
  return new NextResponse(hit.body, {
    headers: {
      "content-type": hit.type,
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
}
