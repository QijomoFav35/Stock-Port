/** Market insights: why stocks are moving and what past days suggest. Server component, read from memory. */
import { getMarketRead } from "@/lib/marketRead";
import ReadCards from "@/components/ReadCards";

export default async function MarketRead({ max }: { max?: number }) {
  const r = await getMarketRead().catch(() => undefined);
  return <ReadCards cards={r?.cards ?? []} max={max} />;
}
