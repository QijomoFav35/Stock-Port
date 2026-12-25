/**
 * The Discover feed on the home page: every stock with its price, today's move and one line from each side of its case
 * (lib/thesis.ts). Built by the warm loop every 30 seconds and saved, so the page reads it from memory and never waits.
 */
import { UNIVERSE } from "@/lib/baskets";
import { companyName, quote, ticker } from "@/lib/insights";
import { recall, remember } from "@/lib/keep";
import { getThesis } from "@/lib/thesis";

export type DiscoverItem = { symbol: string; ticker: string; name: string; price?: number; d1?: number; bull?: string; bear?: string };

const KEEP = "stockport:discover:v3";
const g = globalThis as unknown as { __discover?: DiscoverItem[]; __discoverSaved?: number; __discoverBoot?: Promise<void> };

export function loadDiscover(): Promise<void> {
  return (g.__discoverBoot ??= recall<{ at: number; list: DiscoverItem[] }>(KEEP).then((x) => {
    // A saved price older than half an hour isn't shown. The first build after a start brings the current one.
    const old = Date.now() - (x?.at ?? 0) > 30 * 60_000;
    if (x?.list?.length) g.__discover ??= old ? x.list.map((i) => ({ ...i, price: undefined, d1: undefined })) : x.list;
  }));
}

export async function warmDiscover(): Promise<void> {
  const list = await Promise.all(
    UNIVERSE.map(async (symbol): Promise<DiscoverItem> => {
      const [q, t] = await Promise.all([quote(symbol).catch(() => undefined), getThesis(symbol)]);
      return { symbol, ticker: ticker(symbol), name: companyName(symbol), price: q?.price, d1: q?.d1, bull: t?.bull[0].text, bear: t?.bear[0].text };
    }),
  );
  if (!list.some((x) => x.price)) return;
  g.__discover = list;
  if (Date.now() - (g.__discoverSaved ?? 0) < 5 * 60_000) return;
  g.__discoverSaved = Date.now();
  await remember(KEEP, { at: Date.now(), list }, 3 * 86_400);
}

/** Stocks with both cases come first, then what moved most. Before the first build the stocks are listed by name alone. */
export async function getDiscover(): Promise<DiscoverItem[]> {
  await loadDiscover();
  const list = g.__discover ?? UNIVERSE.map((symbol) => ({ symbol, ticker: ticker(symbol), name: companyName(symbol) }) as DiscoverItem);
  return [...list].sort((a, b) => Number(!!b.bull) - Number(!!a.bull) || Math.abs(b.d1 ?? 0) - Math.abs(a.d1 ?? 0));
}
