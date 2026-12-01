import type { CSSProperties } from "react";
import Emblem from "@/components/Emblem";
import { LogoMark } from "@/components/Navbar";

export const metadata = {
  title: "Brand kit · Stock Port",
  description: "The Stock Port emblem, wordmark, app icon and colors, and the story behind them.",
};

const BLUE = "#0000FF";
const PINK = "#FEA8CD";
const INK = "#0A0B0D";

function Wordmark({ color, size = 30 }: { color: string; size?: number }) {
  return (
    <span className="nowrap" style={{ fontFamily: "var(--font-montserrat), sans-serif", fontWeight: 700, letterSpacing: ".3em", fontSize: size, color }}>
      STOCK PORT
    </span>
  );
}

const panel = (bg: string): CSSProperties => ({ background: bg, borderRadius: 18, padding: 32, border: "1px solid var(--line)" });

export default function BrandKit() {
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 1040 }}>
        <h1 className="disp" style={{ fontSize: "clamp(36px,6vw,56px)", margin: 0 }}>
          Brand kit
        </h1>
        <p className="muted" style={{ maxWidth: 640, fontSize: 17, marginTop: 12 }}>
          Every part of the mark is something Stock Port does. The arch is the port of entry to Tokenized Stocks. The three candles inside are your stocks,
          the last one rising. The ring of 24 dots is the market clock: stocks now trade 23 hours a day, so 23 dots are lit and one is open. That open dot is
          the gap when the market is closed, the hours Loan Guard watches your loan.
        </p>

        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", marginTop: 28 }}>
          {(
            [
              ["The arch", "Your port of entry. Borrow, buy and guard, all through one gate."],
              ["The candles", "Your stocks stay yours. You borrow against them instead of selling."],
              ["The open dot", "The market gap. Loan Guard repays part of your loan before it."],
            ] as const
          ).map(([t, d]) => (
            <div key={t} className="card" style={{ padding: 20 }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{t}</div>
              <div className="muted" style={{ fontSize: 14, marginTop: 6 }}>
                {d}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", marginTop: 16 }}>
          <div style={{ ...panel(BLUE), display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
            <Emblem size={104} title="Stock Port emblem on blue" />
            <Wordmark color="#fff" />
          </div>
          <div style={{ ...panel("#fff"), display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
            <Emblem size={104} fg={BLUE} bg="#fff" accent={BLUE} title="Stock Port emblem on white" />
            <Wordmark color={INK} />
          </div>
          <div style={{ ...panel(BLUE), textAlign: "center" }}>
            <Emblem size={200} title="Stock Port emblem, stacked" />
            <div style={{ marginTop: 16 }}>
              <Wordmark color="#fff" size={28} />
            </div>
            <div style={{ color: PINK, letterSpacing: ".25em", fontSize: 13, marginTop: 10, fontWeight: 600 }}>BORROW WITHOUT SELLING</div>
          </div>
          <div style={{ ...panel("#F4F5F7"), display: "flex", alignItems: "center", justifyContent: "center", gap: 24, flexWrap: "wrap" }}>
            {[128, 64, 32, 16].map((s) => (
              <div key={s} style={{ textAlign: "center" }}>
                <LogoMark size={s} />
                <div className="muted num" style={{ fontSize: 12, marginTop: 6 }}>
                  {s}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginTop: 24, fontSize: 14 }}>
          {(
            [
              ["Base Blue", BLUE],
              ["Signal Pink", PINK],
              ["Ink", INK],
              ["White", "#FFFFFF"],
            ] as const
          ).map(([n, c]) => (
            <span key={n} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 28, height: 28, borderRadius: 8, background: c, border: "1px solid var(--line)" }} />
              {n} <span className="num muted">{c}</span>
            </span>
          ))}
        </div>
      </section>
    </main>
  );
}
