import { getUsage, type UsageSummary } from "@/lib/usage";
import TxFeed from "@/components/TxFeed";
import { notDust } from "@/lib/txDust";

/**
 * Home: the latest real Stock Port txs on Base (found by our Builder Code), as a small moving feed.
 * Hidden until there is at least one, so it never shows an empty box.
 */
export default async function ProofStrip() {
  const u = await Promise.race<UsageSummary | undefined>([
    getUsage().catch(() => undefined),
    new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500)),
  ]);
  const recent = u?.recent?.filter(notDust) ?? [];
  if (!u?.configured || !recent.length) return null;
  return <TxFeed initial={recent.map((t) => ({ hash: t.hash, kind: t.kind, wallet: t.wallet, amount: t.amount }))} />;
}
