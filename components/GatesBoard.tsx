/**
 * Departures-board style menu: every gate is one thing you can do at Stock Port. Each row opens that feature's page.
 * Terminal A = loans (borrow, guard, spend), B = buy (baskets, Loop, AutoPilot), C = community and public proof.
 */
import Link from "next/link";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { getT } from "@/lib/i18nServer";
import type { Key } from "@/lib/i18n";

type Status = "Boarding" | "Open" | "Next";
type Gate = { gate: string; action: string; what: Key; status: Status; href: string };

const GATES: Gate[] = [
  { gate: "A1", action: "BORROW", what: "board.a1", status: "Boarding", href: "/borrow" },
  { gate: "A2", action: "LOAN GUARD", what: "board.a2", status: LOAN_GUARD ? "Open" : "Next", href: "/borrow#guard" },
  { gate: "A3", action: "SPEND AGENT", what: "board.a3", status: "Open", href: "/agent" },
  { gate: "B1", action: "BUY", what: "board.b1", status: "Open", href: "/baskets" },
  { gate: "B2", action: "LOOP", what: "board.b3", status: "Boarding", href: "/loop" },
  { gate: "B3", action: "AUTOPILOT", what: "board.b2", status: "Boarding", href: "/baskets?mode=autopilot" },
  { gate: "C1", action: "CREWS", what: "board.d1", status: "Open", href: "/crews" },
  { gate: "C2", action: "STATS", what: "board.c1", status: "Open", href: "/stats" },
];

const STATUS: Record<Status, { background: string; color: string }> = {
  Boarding: { background: "#B6F569", color: "#0A0B0D" },
  Open: { background: "rgba(255,255,255,.14)", color: "#fff" },
  Next: { background: "#FFD12F", color: "#0A0B0D" },
};

export default async function GatesBoard() {
  const t = await getT();
  return (
    <nav className="board" aria-label="Stock Port routes">
      <div className="board-head" aria-hidden="true">
        <span>{t("board.route")}</span>
        <span>{t("board.departure")}</span>
        <span className="board-what">{t("board.destination")}</span>
        <span style={{ textAlign: "right" }}>{t("board.status")}</span>
      </div>
      {GATES.map((g) => (
        <Link key={g.gate} href={g.href} className="board-row" aria-label={`${g.gate}, ${g.action.toLowerCase()}: ${t(g.what)}. ${t(`board.${g.status}` as Key)}.`}>
          <span className="num board-gate" aria-hidden="true">
            {g.gate}
          </span>
          <span className="num board-flap" aria-hidden="true">
            {g.action.split("").map((c, i) => (
              <span key={i} className="flap" style={{ animationDelay: `${i * 40}ms` }}>
                {c === " " ? " " : c}
              </span>
            ))}
          </span>
          <span className="board-what" aria-hidden="true">
            {t(g.what)}
          </span>
          <span style={{ textAlign: "right" }} aria-hidden="true">
            <span className="board-status" style={STATUS[g.status]}>
              {t(`board.${g.status}` as Key)}
            </span>
          </span>
        </Link>
      ))}
    </nav>
  );
}
