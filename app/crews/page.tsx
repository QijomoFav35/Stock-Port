import Link from "next/link";
import GateHead from "@/components/GateHead";
import CrewActions from "@/components/CrewActions";
import { getCrewBoard, type CrewBoard } from "@/lib/crewBoard";
import { CREW_PORTS } from "@/lib/crews";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Crews · Stock Port",
  description:
    "Meme communities open a crew port on Base, pick the stock basket they hold, and climb the board by members who hold it with Loan Guard on. Volume doesn't count.",
};

export default async function CrewsPage() {
  let board: CrewBoard = { crews: [], asOf: Date.now(), live: !!CREW_PORTS };
  let error = "";
  try {
    board = await getCrewBoard();
  } catch {
    error = "The crew board couldn't be read right now. Refresh in a minute.";
  }
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 980 }}>
        <GateHead
          page
          gate="C2"
          label="Crew Ports"
          title={
            <>
              Your meme crew, <em>backed by stocks.</em>
            </>
          }
          sub="Every launchpad pays holders in stock. Crew Ports is what a community does next: pick one stock basket, hold it together, and borrow against it with Loan Guard on. The board ranks crews by members who hold and stay shielded, never by volume."
        />

        <div style={{ display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" }}>
          <div className="card" style={{ padding: 22 }}>
            <h2 className="card-title" style={{ marginTop: 0 }}>Crew board</h2>
            {error && <p className="err">{error}</p>}
            {!error && board.crews.length === 0 && (
              <p className="muted" style={{ fontSize: 14 }}>
                {board.live ? "No crews yet. Open the first port for your community." : "Crews open as soon as the Crew Ports contract is live."}
              </p>
            )}
            {board.crews.length > 0 && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr className="muted" style={{ textAlign: "left", fontSize: 12 }}>
                    <th style={{ padding: "6px 0" }}>#</th>
                    <th>Crew</th>
                    <th>Basket</th>
                    <th title="Members with Loan Guard on" style={{ textAlign: "right" }}>
                      Shielded
                    </th>
                    <th title="Members holding the basket" style={{ textAlign: "right" }}>
                      Holding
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
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
              Read live from Base. Shielded = Loan Guard on with at least $1 in reserve. Holding = at least $1 of the crew&apos;s basket in the wallet, or
              shielded. {CREW_PORTS && (
                <a href={`https://basescan.org/address/${CREW_PORTS}#events`} target="_blank" rel="noreferrer">
                  Every join is public on Basescan.
                </a>
              )}
            </p>
          </div>

          <div style={{ display: "grid", gap: 20 }}>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Open a crew port</h2>
              <CrewActions mode={{ kind: "create" }} />
            </div>
            <div className="card" style={{ padding: 22 }}>
              <h2 className="card-title" style={{ marginTop: 0 }}>Weekend Shield</h2>
              <p style={{ fontSize: 14, lineHeight: 1.5 }}>
                Stocks don&apos;t trade from Friday&apos;s close to Sunday night, so a weekend drop can hit your loan all at once on Monday. Members with Loan
                Guard on at Friday&apos;s close earn the Weekend Shield on their crew page, and every shielded member moves the crew up the board.
              </p>
              <Link href="/borrow" className="btn btn-ghost" style={{ marginTop: 8 }}>
                Switch on Loan Guard
              </Link>
            </div>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 20 }}>
          Crews are open to anyone and are not endorsed by Stock Port. Tokenized stocks track a reference price and give no shareholder rights. Not
          available in the US, UK or other restricted regions. Not financial advice.
        </p>
      </section>
    </main>
  );
}
