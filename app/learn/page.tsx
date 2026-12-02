import Link from "next/link";
import type { CSSProperties } from "react";
import GateHead from "@/components/GateHead";
import { GUIDES } from "@/lib/learn";

export const metadata = {
  title: "Learn · Stock Port",
  description: "Short guides for your first tokenized stock: what stocks are, how to buy one on Base, how to earn on it and how to borrow without selling.",
};

const LEVELS = [
  { name: "Beginner", tone: "learn-beginner", note: "Never owned a stock? Start with these." },
  { name: "Intermediate", tone: "learn-mid", note: "You hold stocks. Make them work for you." },
  { name: "Advanced", tone: "learn-adv", note: "Know the risks before you go bigger." },
] as const;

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
        {LEVELS.map((lvl) => {
          const guides = GUIDES.filter((g) => g.level === lvl.name);
          return (
          <div key={lvl.name} className="learn-level">
            <h2 className="learn-lvl disp">{lvl.name}</h2>
            <p className="muted learn-note">{lvl.note}</p>
            <div className="learn-grid" style={{ "--n": guides.length } as CSSProperties}>
              {guides.map((g) => (
                <Link key={g.slug} href={`/learn/${g.slug}`} className={`card learn-card ${lvl.tone}`}>
                  <span className="learn-min">{g.minutes} min read</span>
                  <strong className="learn-title">{g.title}</strong>
                  <span className="learn-sum">{g.summary}</span>
                  <span className="learn-more">Read guide →</span>
                </Link>
              ))}
            </div>
          </div>
          );
        })}
      </section>
    </main>
  );
}
