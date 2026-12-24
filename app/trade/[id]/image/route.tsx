/** GET /trade/<id>/image?style=port&usd=1: the PNL card of a closed trade, built from the trade itself. */
import { getPerpMarkets } from "@/lib/perpMarkets";
import { sharedTrade } from "@/lib/perpProof";
import { heldFor } from "@/lib/perpTrades";
import { pnlCard } from "@/lib/pnlCard";
import { cardStyle } from "@/lib/pnlStyles";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  const t = await sharedTrade(id);
  if (!t) return new Response("This trade isn't available.", { status: 404 });
  const feed = (await getPerpMarkets().catch(() => [])).find((m) => m.symbol === t.symbol)?.feed;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro").replace(/\/$/, "");
  return pnlCard(
    {
      symbol: t.symbol,
      side: t.side,
      lev: t.lev,
      entry: t.entry,
      last: t.exit,
      open: false,
      roe: t.roe,
      pnl: q.get("usd") === "1" ? t.pnl : undefined,
      from: t.openedAt,
      to: t.closedAt,
      held: t.openedAt ? heldFor(t.openedAt, t.closedAt) : undefined,
      how: t.how,
      link: `${site}/trade/${t.id}`,
    },
    feed,
    cardStyle(q.get("style")),
    { "cache-control": "public, max-age=86400" },
  );
}
