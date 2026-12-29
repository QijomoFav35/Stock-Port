/** Search over stocks and baskets, by ticker, company or basket name. */
import { BASKETS, UNIVERSE, type Basket } from "@/lib/baskets";
import { COMPANY, companyName, ticker } from "@/lib/companies";

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** 0 = the whole word, 1 = the start, 2 = somewhere inside. Undefined = no match. */
const rank = (q: string, ...words: string[]) => {
  const best = Math.min(...words.map(plain).map((w) => (w === q ? 0 : w.startsWith(q) ? 1 : w.includes(q) ? 2 : 9)));
  return best < 9 ? best : undefined;
};

/** Stocks that match, then baskets by name, then baskets that hold a matching stock. An empty search lists everything. */
export function find(typed: string): { stocks: string[]; baskets: Basket[] } {
  const q = plain(typed);
  if (!q) return { stocks: typed.trim() ? [] : [...UNIVERSE], baskets: typed.trim() ? [] : BASKETS };
  const stocks = UNIVERSE.map((s) => ({ s, r: rank(q, ticker(s), s, companyName(s), COMPANY[s]?.news ?? "") }))
    .filter((x) => x.r !== undefined)
    .sort((a, b) => a.r! - b.r!)
    .map((x) => x.s as string);
  const named = BASKETS.filter((b) => rank(q, b.name) !== undefined);
  // Two letters match half the list by accident, so what a basket holds counts from three.
  const holds = q.length < 3 ? [] : BASKETS.filter((b) => !named.includes(b) && b.legs.some((l) => stocks.includes(l.symbol)));
  return { stocks, baskets: [...named, ...holds] };
}

/** The stock someone clearly means: a ticker or name typed in full, or its first three letters or more. */
export function meant(typed: string): string | undefined {
  const q = plain(typed);
  const names = (s: string) => [ticker(s), s, companyName(s), COMPANY[s]?.news ?? ""].map(plain);
  return UNIVERSE.find((s) => q && names(s).includes(q)) ?? UNIVERSE.find((s) => q.length > 2 && names(s).some((n) => n.startsWith(q)));
}
