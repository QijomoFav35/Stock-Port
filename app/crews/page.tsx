import Link from "next/link";
import GateHead from "@/components/GateHead";
import CrewActions from "@/components/CrewActions";
import { getCrewBoard, type CrewBoard } from "@/lib/crewBoard";
import { CREWS } from "@/lib/crews";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Crews · Stock Port",
  description:
    "Start a crew for your memecoin community on Base, pick the stock basket you all hold, and send your coin's fees to a crew treasury that buys the basket and keeps earning.",
};

export default async function CrewsPage() {
  let board: CrewBoard = { crews: [], asOf: Date.now(), live: !!CREWS };
  let error = "";
  try {
    board = await getCrewBoard();
  } catch {
    error = "The crew leaderboard couldn't be read right now. Refresh in a minute.";
  }
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 980 }}>
        <GateHead
          page
          gate="C2"
          label="Crews"
          title={
            <>
              Meme crews, <em>backed by stocks.</em>
            </>
          }
          sub="Start a crew for your memecoin community and pick one stock basket. Send your coin's trading fees to the crew treasury, and anyone can tap Invest to turn them into that basket, which then earns on Aave. If the crew needs cash, its Safe can borrow USDC against the basket instead of selling it."
        />

        <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", alignItems: "stretch" }}>
          <div className="card" style={{ padding: 22 }}>
            <h2 className="card-title" style={{ marginTop: 0 }}>Crew leaderboard</h2>
            {error && <p className="err" role="alert">{error}</p>}
            {!error && board.crews.length === 0 && (
              <p className="muted" style={{ fontSize: 14 }}>
                {board.live ? "No crews yet. Start the first one for your community." : "Crews open as soon as the Crews contract is live."}
              </p>
            )}
            {board.crews.length > 0 && (
              <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr className="muted" style={{ textAlign: "left", fontSize: 12 }}>
                    <th style={{ padding: "6px 0" }}>#</th>
                    <th>Crew</th>
                    <th>Basket</th>
                    <th title="Members with Loan Guard on: they borrow against the basket instead of selling it" style={{ textAlign: "right" }}>
                      Loan Guard on
                    </th>
                    <th title="Members holding at least $1 of the basket" style={{ textAlign: "right" }}>
                      Holders
                    </th>
                    <th style={{ textAlign: "right" }}>Members</th>
                  </tr>
                </thead>
                <tbody>
                  {board.crews.slice(0, 50).map((c, i) => (
                    <tr key={c.id} style={{ borderTop: "1px solid var(--line)" }}>
                      <td className="num" style={{ padding: "10px 0" }}>
                        {i + 1}
                      </td>
                      <td>
                        <Link href={`/crews/${c.slug}`}>{c.slug}</Link>
                      </td>
                      <td>{c.basketName}</td>
                      <td className="num" style={{ textAlign: "right" }}>
                        {c.shielded}
                      </td>
                      <td className="num" style={{ textAlign: "right" }}>
                        {c.holders}
                      </td>
                      <td className="num" style={{ textAlign: "right" }}>
                        {c.members}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
              Crews rank by members with Loan Guard on, never by trading volume. Read live from Base. Loan Guard on = at least $1 in the Loan Guard reserve. Holders = at least $1 of the crew&apos;s basket in the wallet, or
              Loan Guard on. {CREWS && (
                <a href={`https://basescan.org/address/${CREWS}#events`} target="_blank" rel="noreferrer">
                  Every join is public on Basescan.
                </a>
              )}
            </p>
          </div>

          <div className="card" style={{ padding: 22 }}>
            <h2 className="card-title" style={{ marginTop: 0 }}>Start a crew</h2>
            <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>
              Name your crew, pick its basket, and share the link with your community. Joining is free and onchain.
            </p>
            <CrewActions mode={{ kind: "create" }} />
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
