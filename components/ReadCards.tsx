"use client";
/** The Market read cards, each with Save (downloads the card image) and Share (pop-up with a ready post for X). */
import Link from "next/link";
import { useEffect, useState } from "react";
import { TONES, type ReadCard } from "@/lib/readCards";

function cardUrl(kind: string) {
  return `${window.location.origin}/read/${kind}`;
}

async function saveImage(kind: string) {
  try {
    const r = await fetch(`/read/${kind}/image`);
    if (!r.ok) throw new Error("image");
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stock-port-${kind}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch {
    window.open(`/read/${kind}/image`, "_blank", "noopener");
  }
}

function Card({ c, onShare, compact = false }: { c: ReadCard; onShare?: () => void; compact?: boolean }) {
  const t = TONES[c.tone];
  const btn = { font: "600 13px var(--font-inter), system-ui, sans-serif", borderRadius: 999, padding: "7px 13px", cursor: "pointer" } as const;
  return (
    <div
      style={{
        background: t.bg,
        color: t.fg,
        border: t.border ? `1px solid ${t.border}` : "1px solid transparent",
        borderRadius: 22,
        padding: compact ? 16 : "20px 20px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        minHeight: compact ? 0 : 230,
      }}
    >
      <span style={{ alignSelf: "flex-start", fontWeight: 700, fontSize: 12, padding: "5px 10px", borderRadius: 999, background: t.chip }}>{c.tag}</span>
      <div style={{ fontFamily: "var(--font-montserrat), sans-serif", fontWeight: 800, fontSize: compact ? 22 : 26, lineHeight: 1.15, letterSpacing: -0.5 }}>{c.headline}</div>
      {c.meter !== undefined && (
        <div>
          <div style={{ position: "relative", height: 10, borderRadius: 999, background: "linear-gradient(90deg,#FC401F,#FFD12F 50%,#66C800)", margin: "6px 0 4px" }}>
            <i style={{ position: "absolute", top: -5, left: `calc(${c.meter}% - 3px)`, width: 6, height: 20, borderRadius: 3, background: "#0A0B0D" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, opacity: 0.7 }}>
            <span>0 very scared</span>
            <span>50 calm</span>
            <span>100 very greedy</span>
          </div>
        </div>
      )}
      {!compact && <div style={{ fontSize: 14, lineHeight: 1.45, opacity: 0.92 }}>{c.line}</div>}
      {!compact && (
        <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, opacity: 0.85 }}>{c.source}</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {c.cta && (
              <Link href={c.cta.href} style={{ ...btn, border: "1.5px solid currentColor", color: "inherit", textDecoration: "none" }}>
                {c.cta.label}
              </Link>
            )}
            <button type="button" onClick={() => saveImage(c.kind)} style={{ ...btn, border: "1.5px solid currentColor", background: "transparent", color: "inherit" }}>
              Save
            </button>
            <button type="button" onClick={onShare} style={{ ...btn, border: `1.5px solid ${t.button}`, background: t.button, color: t.buttonText }}>
              Share on X
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareModal({ c, onClose }: { c: ReadCard; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(cardUrl(c.kind));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [c.kind, onClose]);
  const intent = `https://x.com/intent/post?${new URLSearchParams({ text: c.share, url })}`;
  const pill = { borderRadius: 999, padding: "11px 18px", fontWeight: 600, fontSize: 14, cursor: "pointer", border: 0 } as const;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share this card"
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(10,11,13,0.45)", display: "grid", placeItems: "center", zIndex: 60, padding: 16 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 22, padding: 20, width: "min(460px, 100%)", display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 20px 60px rgba(0,0,40,0.18)" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 16 }}>Share this card</strong>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: 0, background: "transparent", fontSize: 20, cursor: "pointer", color: "var(--g60)" }}>
            ×
          </button>
        </div>
        <Card c={c} compact />
        <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 12, fontSize: 14, lineHeight: 1.5 }}>
          {c.share}
          <br />
          <span style={{ color: "var(--blue)", wordBreak: "break-all" }}>{url}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a href={intent} target="_blank" rel="noreferrer" style={{ ...pill, background: "#0A0B0D", color: "#fff", textDecoration: "none", fontWeight: 700 }}>
            Post on X
          </a>
          <button
            type="button"
            style={{ ...pill, background: "var(--raised)", color: "var(--ink)" }}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${c.share} ${url}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              } catch {}
            }}
          >
            {copied ? "Copied" : "Copy text"}
          </button>
          <button type="button" style={{ ...pill, background: "var(--raised)", color: "var(--ink)" }} onClick={() => saveImage(c.kind)}>
            Save image
          </button>
        </div>
      </div>
    </div>
  );
}

function ago(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 1 ? "just now" : m === 1 ? "1 minute ago" : m < 60 ? `${m} minutes ago` : `${Math.round(m / 60)} hours ago`;
}

export default function ReadCards({ cards: first, asOf: firstAt }: { cards: ReadCard[]; asOf: number }) {
  const [open, setOpen] = useState<ReadCard | null>(null);
  const [cards, setCards] = useState(first);
  const [asOf, setAsOf] = useState(firstAt);
  const [now, setNow] = useState(firstAt);
  // Keep the cards live while the page is open: re-read every minute, and tick the "updated" label.
  useEffect(() => {
    setNow(Date.now());
    let dead = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        const j = await (await fetch("/api/market-read", { cache: "no-store" })).json();
        if (!dead && j.ok && Array.isArray(j.cards)) {
          setCards(j.cards);
          setAsOf(j.asOf);
        }
      } catch {}
    };
    const poll = setInterval(pull, 60_000);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      dead = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);
  return (
    <>
      <div className="muted" style={{ fontSize: 13, margin: "-4px 0 12px", display: "flex", alignItems: "center", gap: 8 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: "var(--green)", display: "inline-block" }} />
        Live. Prices updated {ago(now - asOf)}. The cards rewrite themselves as the market moves.
      </div>
      <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        {cards.map((c) => (
          <Card key={c.kind} c={c} onShare={() => setOpen(c)} />
        ))}
      </div>
      {open && <ShareModal c={open} onClose={() => setOpen(null)} />}
    </>
  );
}
