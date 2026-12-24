/** GET /api/perps/card?who=0x..&id=98-0&style=port&usd=1: the PNL card of a position that is open right now. */
import { getAddress, isAddress } from "viem";
import { book } from "@/lib/perpBook";
import { getPerpMarkets, perpPrice } from "@/lib/perpMarkets";
import { pnl } from "@/lib/perps";
import { heldFor } from "@/lib/perpTrades";
import { pnlCard } from "@/lib/pnlCard";
import { cardStyle } from "@/lib/pnlStyles";
import { logAndMask } from "@/lib/safeError";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const who = q.get("who") ?? "";
  if (!isAddress(who) || !/^\d{1,4}-\d{1,3}$/.test(q.get("id") ?? "")) return new Response("Bad request", { status: 400 });
  try {
    const markets = await getPerpMarkets();
    const p = (await book(getAddress(who), markets)).positions.find((x) => x.id === q.get("id"));
    const m = markets.find((x) => x.pair === p?.pair);
    const mark = p && ((await perpPrice(p.pair)) ?? m?.price);
    if (!p || !m || !mark) return new Response("This position isn't open.", { status: 404 });
    const gain = Math.max(pnl(p, mark), -p.margin);
    const now = Math.floor(Date.now() / 1000);
    const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro").replace(/\/$/, "");
    return await pnlCard(
      { symbol: p.symbol, side: p.side, lev: p.lev, entry: p.entry, last: mark, open: true, roe: (gain / p.margin) * 100, pnl: q.get("usd") === "1" ? gain : undefined, from: p.openedAt, to: now, held: p.openedAt ? heldFor(p.openedAt, now) : undefined, link: `${site}/perps?stock=${p.symbol}` },
      m.feed,
      cardStyle(q.get("style")),
      { "cache-control": "private, no-store" },
    );
  } catch (e) {
    return new Response(logAndMask("perps card", e), { status: 502 });
  }
}
