import Link from "next/link";
import GateHead from "@/components/GateHead";
import { GUIDES } from "@/lib/learn";

export const metadata = {
  title: "Learn · Stock Port",
  description: "Short guides for your first tokenized stock: what stocks are, how to buy one on Base, how to earn on it and how to borrow without selling.",
};

const LEVELS = ["Start here", "Next step", "Go deeper"] as const;

export default function LearnPage() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 880 }}>
        <GateHead
          page
          gate="L1"
          label="Learn"
          help=""
          title={
            <>
              New to stocks? <em>Start here.</em>
            </>
          }
          sub="Short guides in plain words. Each one takes a few minutes and ends with a button to try it on Stock Port."
        />
        {LEVELS.map((lvl) => (
          <div key={lvl} style={{ marginTop: 28 }}>
            <h2 className="learn-lvl">{lvl}</h2>
            <div className="learn-grid">
              {GUIDES.filter((g) => g.level === lvl).map((g) => (
                <Link key={g.slug} href={`/learn/${g.slug}`} className="card pad learn-card">
                  <span className="muted learn-min">{g.minutes} min read</span>
                  <strong className="learn-title">{g.title}</strong>
                  <span className="muted">{g.summary}</span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
