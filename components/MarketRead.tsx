/** Market insight cards of the given kinds. Server component, read from memory. */
import { getMarketRead } from "@/lib/marketRead";
import ReadCards from "@/components/ReadCards";
import type { ReadKind } from "@/lib/readCards";

export default async function MarketRead({ kinds, max, quiet }: { kinds: ReadKind[]; max?: number; quiet?: boolean }) {
  const r = await getMarketRead().catch(() => undefined);
  return <ReadCards cards={(r?.cards ?? []).filter((c) => kinds.includes(c.kind))} kinds={kinds} max={max} quiet={quiet} />;
}
