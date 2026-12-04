import { miniAppMeta } from "@/lib/miniapp";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAddress, type Address } from "viem";
import GateHead from "@/components/GateHead";
import CrewActions from "@/components/CrewActions";
import CrewTreasury from "@/components/CrewTreasury";
import { publicClient } from "@/lib/publicClient";
import { CREWS, crewId, crewPortsAbi, isSlug } from "@/lib/crews";
import { LOAN_GUARD, loanGuardAbi } from "@/lib/loanGuard";
import { getBasket } from "@/lib/baskets";
import { shortAddr as short } from "@/lib/format";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return {
    title: `${slug} crew · Stock Port`,
    description: `The ${slug} crew turns its coin fees into a stock basket that earns on Aave, and borrows USDC against it instead of selling. Join with one tx.`,
    other: miniAppMeta({ title: `Join the ${slug} crew` }),
  };
}

export default async function CrewPage({ params }: Props) {
  const { slug } = await params;
  if (!isSlug(slug) || !CREWS) notFound();
  const id = crewId(slug);
  const c = await publicClient.readContract({ address: CREWS, abi: crewPortsAbi, functionName: "crew", args: [id] }).catch(() => undefined);
  if (!c || c[4] === 0n) notFound();
  const [, basketId, creator, memberCount] = c;
  const basket = getBasket(basketId);
  const members = (
    await publicClient.readContract({ address: CREWS, abi: crewPortsAbi, functionName: "membersOf", args: [id, 0n, 100n] }).catch(() => [] as readonly Address[])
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
  const xText = encodeURIComponent(`The ${slug} crew holds ${basket.name} on Base and borrows against it with Loan Guard on. Join the crew:`);

  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 980 }}>
        <GateHead
          page
          gate="C2"
          label="Crew"
          title={
            <>
              {slug} <em>holds {basket.name}.</em>
            </>
          }
          sub={basket.thesis}
        />
        <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", alignItems: "start" }}>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              {(
                [
                  ["Members", Number(memberCount)],
                  ["Loan Guard on", shielded.size],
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
                    {m === creator ? " · started the crew" : ""}
                  </a>
                  {shielded.has(m) ? <span className="chip-up">Loan Guard on</span> : <span className="muted">no Loan Guard yet</span>}
                </div>
              ))}
              {Number(memberCount) > members.length && <div className="muted">and {Number(memberCount) - members.length} more</div>}
            </div>
          </div>
          <div style={{ display: "grid", gap: 20, minWidth: 0 }}>
            <div className="card" style={{ padding: 22, minWidth: 0 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Crew treasury</h2>
              <CrewTreasury crewId={id} basketId={basket.id} creator={getAddress(creator)} />
            </div>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Join the crew</h2>
              <CrewActions mode={{ kind: "crew", slug, basket: basket.id }} />
            </div>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Onboard your crew</h2>
              <p style={{ fontSize: 14 }}>Share this page in your community chat. Every holder with Loan Guard on moves the crew up the leaderboard.</p>
              <a
                className="btn btn-ghost"
                style={{ marginTop: 8 }}
                target="_blank"
                rel="noreferrer"
                href={`https://x.com/intent/post?text=${xText}&url=${encodeURIComponent(`https://www.stockport.pro/crews/${slug}`)}`}
              >
                Post it on X
              </a>
              <p style={{ fontSize: 13, marginTop: 12 }}>
                <Link href="/crews">See the crew leaderboard</Link>
              </p>
            </div>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 20 }}>
          Crews are open to anyone and are not endorsed by Stock Port. Tokenized stocks track a reference price and give no shareholder rights. Not
          available in the US, UK or other restricted regions.
        </p>
      </section>
    </main>
  );
}
