import Link from "next/link";
import { getUsage, type UsageSummary } from "@/lib/usage";

/**
 * Onchain proof on the landing page: counts of real Stock Port txs (found by our Builder Code) and a link to the
 * latest one on Basescan. Hidden until there is at least one, so it never shows a zero.
 */
export default async function ProofStrip() {
  const u = await Promise.race<UsageSummary | undefined>([
    getUsage().catch(() => undefined),
    new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500)),
  ]);
  if (!u?.configured || !u.txs) return null;
  const last = u.recent?.[0];
  return (
    <div
      className="r4"
      style={{
        display: "inline-flex",
        flexWrap: "wrap",
        justifyContent: "center",
        alignItems: "center",
        gap: "6px 14px",
        marginTop: 22,
        padding: "8px 16px",
        borderRadius: 999,
        border: "1px solid var(--line)",
        background: "#fff",
        fontSize: 13,
      }}
    >
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
        <span className="live" /> On Base mainnet
      </span>
      <span className="num" title={u.scannedTo ? `Counted onchain up to Base block ${u.scannedTo.toLocaleString("en-US")}` : undefined}>
        {u.txs.toLocaleString("en-US")} {u.txs === 1 ? "tx" : "txs"}
        {u.wallets ? ` · ${u.wallets.toLocaleString("en-US")} ${u.wallets === 1 ? "wallet" : "wallets"}` : ""}
      </span>
      {last && (
        <a href={`https://basescan.org/tx/${last.hash}`} target="_blank" rel="noreferrer">
          Latest tx
        </a>
      )}
      <Link href="/stats">Onchain stats</Link>
    </div>
  );
}
