import Link from "next/link";
import { notFound } from "next/navigation";
import { getAddress, type Address } from "viem";
import GateHead from "@/components/GateHead";
import SquadActions from "@/components/SquadActions";
import { publicClient } from "@/lib/publicClient";
import { SQUADS, squadId, squadPortsAbi, isSlug } from "@/lib/squads";
import { LOAN_GUARD, loanGuardAbi } from "@/lib/loanGuard";
import { getBasket } from "@/lib/baskets";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return {
    title: `${slug} squad · Stock Port`,
    description: `The ${slug} squad holds a stock basket together on Base and borrows against it with Loan Guard on. Join with one tx.`,
  };
}

const short = (a: Address) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default async function SquadPage({ params }: Props) {
  const { slug } = await params;
  if (!isSlug(slug) || !SQUADS) notFound();
  const id = squadId(slug);
  const c = await publicClient.readContract({ address: SQUADS, abi: squadPortsAbi, functionName: "squad", args: [id] }).catch(() => undefined);
  if (!c || c[4] === 0n) notFound();
  const [, basketId, creator, memberCount] = c;
  const basket = getBasket(basketId);
  const members = (
    await publicClient.readContract({ address: SQUADS, abi: squadPortsAbi, functionName: "membersOf", args: [id, 0n, 100n] }).catch(() => [] as readonly Address[])
  ).map((a) => getAddress(a));
  const shielded = new Set<Address>();
  if (LOAN_GUARD && members.length) {
    const g = await publicClient
      .multicall({ contracts: members.map((u) => ({ address: LOAN_GUARD!, abi: loanGuardAbi, functionName: "guards" as const, args: [u] as const })), allowFailure: true })
      .catch(() => []);
    g.forEach((r, i) => {
      if (r.status === "success" && r.result[1] > 0n && r.result[0] >= 1_000_000n) shielded.add(members[i]);
    });
  }
  const sorted = [...members].sort((a, b) => Number(shielded.has(b)) - Number(shielded.has(a)));
  const xText = encodeURIComponent(`The ${slug} squad holds ${basket.name} on Base and borrows against it with Loan Guard on. Join the squad:`);

  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 980 }}>
        <GateHead
          page
          gate="C2"
          label="Squad"
          title={
            <>
              {slug} <em>holds {basket.name}.</em>
            </>
          }
          sub={basket.thesis}
        />
        <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" }}>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              {(
                [
                  ["Members", Number(memberCount)],
                  ["Diamond hands", shielded.size],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {k}
                  </div>
                  <div className="num" style={{ fontSize: 28 }}>
                    {v}
                  </div>
                </div>
              ))}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 14 }}>
              Basket: {basket.legs.map((l) => `${l.symbol} ${(l.weightBps / 100).toFixed(0)}%`).join(" · ")}
            </div>
            <h2 className="card-title" style={{ marginTop: 20 }}>Members</h2>
            <div style={{ display: "grid", gap: 6, fontSize: 14 }}>
              {sorted.map((m) => (
                <div key={m} className="rule" style={{ minHeight: 40 }}>
                  <a className="num" href={`https://basescan.org/address/${m}`} target="_blank" rel="noreferrer">
                    {short(m)}
                    {m === creator ? " · started the squad" : ""}
                  </a>
                  {shielded.has(m) ? <span className="chip-up">Weekend Shield</span> : <span className="muted">no Loan Guard yet</span>}
                </div>
              ))}
              {Number(memberCount) > members.length && <div className="muted">and {Number(memberCount) - members.length} more</div>}
            </div>
          </div>
          <div style={{ display: "grid", gap: 20 }}>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Join the squad</h2>
              <SquadActions mode={{ kind: "squad", slug, basket: basket.id }} />
            </div>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Shill your squad</h2>
              <p style={{ fontSize: 14 }}>Share this page in your community chat. Every holder with Loan Guard on moves the squad up the leaderboard.</p>
              <a
                className="btn btn-ghost"
                style={{ marginTop: 8 }}
                target="_blank"
                rel="noreferrer"
                href={`https://x.com/intent/post?text=${xText}&url=${encodeURIComponent(`https://www.stockport.pro/squads/${slug}`)}`}
              >
                Post it on X
              </a>
              <p style={{ fontSize: 13, marginTop: 12 }}>
                <Link href="/squads">See the squad leaderboard</Link>
              </p>
            </div>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 20 }}>
          Squads are open to anyone and are not endorsed by Stock Port. Tokenized stocks track a reference price and give no shareholder rights. Not
          available in the US, UK or other restricted regions. Not financial advice.
        </p>
      </section>
    </main>
  );
}
