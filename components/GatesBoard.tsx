/**
 * Home features: every thing you can do at Stock Port, as a plain grid of links (name, one line, arrow).
 * A feature whose contract isn't set on this site says "Soon" and still links to its page.
 */
import Link from "next/link";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { getT } from "@/lib/i18nServer";
import type { Key } from "@/lib/i18n";

type Feature = { name: string; what: Key; href: string; soon?: boolean };

const FEATURES: Feature[] = [
  { name: "Buy", what: "board.b1", href: "/baskets" },
  { name: "Borrow", what: "board.a1", href: "/borrow" },
  { name: "Loop", what: "board.b3", href: "/loop" },
  { name: "Loan Guard", what: "board.a2", href: "/borrow#guard", soon: !LOAN_GUARD },
  { name: "AutoPilot", what: "board.b2", href: "/baskets?mode=autopilot" },
  { name: "Spend Agent", what: "board.a3", href: "/agent" },
  { name: "Communities", what: "board.d1", href: "/communities" },
  { name: "Stats", what: "board.c1", href: "/stats" },
];

export default async function GatesBoard() {
  const t = await getT();
  return (
    <nav className="features" aria-label="What you can do on Stock Port">
      {FEATURES.map((f) => (
        <Link key={f.name} href={f.href} className="feature">
          <span className="feature-name">
            {f.name}
            {f.soon && <span className="feature-soon">Soon</span>}
          </span>
          <span className="feature-what">{t(f.what)}</span>
          <span className="feature-go" aria-hidden="true">
            →
          </span>
        </Link>
      ))}
    </nav>
  );
}
