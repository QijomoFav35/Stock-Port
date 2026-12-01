import Link from "next/link";
import GateHead from "@/components/GateHead";
import SquadActions from "@/components/SquadActions";
import { getSquadBoard, type SquadBoard } from "@/lib/squadBoard";
import { SQUADS } from "@/lib/squads";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Squads · Stock Port",
  description:
    "Start a squad for your memecoin community on Base, pick the stock basket you all hold, and climb the leaderboard with diamond hands. Volume doesn't count.",
};

export default async function SquadsPage() {
  let board: SquadBoard = { squads: [], asOf: Date.now(), live: !!SQUADS };
  let error = "";
  try {
    board = await getSquadBoard();
  } catch {
    error = "The squad leaderboard couldn't be read right now. Refresh in a minute.";
  }
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 980 }}>
        <GateHead
          page
          gate="C2"
          label="Squads"
          title={
            <>
              Your meme squad, <em>backed by stocks.</em>
            </>
          }
          sub="Launchpads already pay memecoin holders in stocks. Squads is what your community does next: pick one stock basket, hold it together, and borrow USDC against it instead of selling. The leaderboard ranks squads by diamond hands, never by volume."
        />

        <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" }}>
          <div className="card" style={{ padding: 22 }}>
            <h2 className="card-title" style={{ marginTop: 0 }}>Squad leaderboard</h2>
            {error && <p className="err">{error}</p>}
            {!error && board.squads.length === 0 && (
              <p className="muted" style={{ fontSize: 14 }}>
                {board.live ? "No squads yet. Start the first one for your community." : "Squads open as soon as the Squads contract is live."}
              </p>
            )}
            {board.squads.length > 0 && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr className="muted" style={{ textAlign: "left", fontSize: 12 }}>
                    <th style={{ padding: "6px 0" }}>#</th>
                    <th>Squad</th>
                    <th>Basket</th>
                    <th title="Holders with Loan Guard on: they borrow against the basket instead of selling it" style={{ textAlign: "right" }}>
                      Diamond hands
                    </th>
                    <th title="Members holding at least $1 of the basket" style={{ textAlign: "right" }}>
                      Holders
                    </th>
                    <th style={{ textAlign: "right" }}>Members</th>
                  </tr>
                </thead>
                <tbody>
                  {board.squads.slice(0, 50).map((c, i) => (
                    <tr key={c.id} style={{ borderTop: "1px solid var(--line)" }}>
                      <td className="num" style={{ padding: "10px 0" }}>
                        {i + 1}
                      </td>
                      <td>
                        <Link href={`/squads/${c.slug}`}>{c.slug}</Link>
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
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
              Read live from Base. Diamond hands = Loan Guard on with at least $1 in reserve. Holders = at least $1 of the squad&apos;s basket in the wallet, or
              diamond hands. {SQUADS && (
                <a href={`https://basescan.org/address/${SQUADS}#events`} target="_blank" rel="noreferrer">
                  Every join is public on Basescan.
                </a>
              )}
            </p>
          </div>

          <div style={{ display: "grid", gap: 20 }}>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Start a squad</h2>
              <SquadActions mode={{ kind: "create" }} />
            </div>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Weekend Shield</h2>
              <p style={{ fontSize: 14, lineHeight: 1.5 }}>
                Stocks don&apos;t trade from Friday&apos;s close to Sunday night, so a weekend drop can hit your loan all at once on Monday. Holders with Loan
                Guard on at Friday&apos;s close get the Weekend Shield badge on their squad page, and every diamond-hands holder moves the squad up the
                leaderboard.
              </p>
              <Link href="/borrow" className="btn btn-ghost" style={{ marginTop: 8 }}>
                Switch on Loan Guard
              </Link>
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
