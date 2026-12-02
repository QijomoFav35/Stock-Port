/**
 * GET /api/stock-icon/TSLAc: the stock's logo, served from this site.
 * Coinbase's icon host does not reliably load when embedded on other sites, so the server fetches it once,
 * keeps it in memory and serves it with a long cache. Only Coinbase icon URLs from the Tokenized Stocks API are fetched.
 */
import { NextResponse } from "next/server";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __icons?: Map<string, { body: ArrayBuffer; type: string } | null> };
const icons = (g.__icons ??= new Map());

function allowed(u: string) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && (url.hostname === "coinbase.com" || url.hostname.endsWith(".coinbase.com"));
  } catch {
    return false;
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  if (!/^[A-Za-z0-9.]{1,16}$/.test(symbol)) return new NextResponse(null, { status: 404 });
  let hit = icons.get(symbol);
  if (hit === undefined) {
    hit = null;
    try {
      const t = (await listTokenizedStocks()).find((x) => x.symbol === symbol);
      if (t?.icon_url && allowed(t.icon_url)) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(t.icon_url, { signal: ctl.signal, headers: { accept: "image/*" }, cache: "no-store" });
        clearTimeout(timer);
        const type = r.headers.get("content-type") ?? "";
        if (r.ok && type.startsWith("image/")) hit = { body: await r.arrayBuffer(), type };
      }
    } catch {
      hit = null;
    }
    // Remember failures only briefly, so a hiccup doesn't hide a logo for long.
    icons.set(symbol, hit);
    if (!hit) setTimeout(() => icons.delete(symbol), 10 * 60_000);
  }
  if (!hit) return new NextResponse(null, { status: 404, headers: { "cache-control": "public, max-age=300" } });
  return new NextResponse(hit.body, { headers: { "content-type": hit.type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } });
}
