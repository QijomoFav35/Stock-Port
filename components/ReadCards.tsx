"use client";
/** The Market read cards, each with Save (downloads the card image) and Share (pop-up with a ready post for X). */
import Link from "next/link";
import { useEffect, useState } from "react";
import { TONES, type ReadCard, type ReadKind } from "@/lib/readCards";

function cardUrl(id: string) {
  return `${window.location.origin}/read/${id}`;
}

async function saveImage(id: string) {
  try {
    const r = await fetch(`/read/${id}/image`);
    if (!r.ok) throw new Error("image");
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stock-port-${id}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch {
    window.open(`/read/${id}/image`, "_blank", "noopener");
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
      <div style={{ fontWeight: 600, fontSize: compact ? 22 : 26, lineHeight: 1.15, letterSpacing: -0.5 }}>{c.headline}</div>
      {!compact && <div style={{ fontSize: 14, lineHeight: 1.45, opacity: 0.92 }}>{c.line}</div>}
      {!compact && (
        <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, opacity: 0.85 }}>
            {c.sources?.length
              ? c.sources.map((x, i) => (
                  <span key={x.label + i}>
                    {i ? ", " : "From "}
                    {x.url ? (
                      <a href={x.url} target="_blank" rel="noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>
                        {x.label}
                      </a>
                    ) : (
                      x.label
                    )}
                  </span>
                ))
              : c.source}
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {c.cta && (
              <Link href={c.cta.href} style={{ ...btn, border: `1.5px solid ${t.button}`, background: t.button, color: t.buttonText, textDecoration: "none" }}>
                {c.cta.label}
              </Link>
            )}
            <button type="button" onClick={() => saveImage(c.id)} style={{ ...btn, border: "1.5px solid currentColor", background: "transparent", color: "inherit" }}>
              Save
            </button>
            <button type="button" onClick={onShare} style={{ ...btn, border: "1.5px solid currentColor", background: "transparent", color: "inherit" }}>
              Share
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
    setUrl(cardUrl(c.id));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [c.id, onClose]);
  const intent = `https://x.com/intent/post?${new URLSearchParams({ text: c.share, url })}`;
  const pill = { borderRadius: 999, padding: "11px 18px", fontWeight: 600, fontSize: 14, cursor: "pointer", border: 0 } as const;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share this card"
      onClick={onClose}
      className="sheet-back"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sheet"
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
          <button type="button" style={{ ...pill, background: "var(--raised)", color: "var(--ink)" }} onClick={() => saveImage(c.id)}>
            Save image
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ReadCards({ cards: first, kinds, max, quiet = false }: { cards: ReadCard[]; kinds: ReadKind[]; max?: number; /** Show nothing instead of a loading state. */ quiet?: boolean }) {
  const [open, setOpen] = useState<ReadCard | null>(null);
  const [cards, setCards] = useState(first);
  const wanted = kinds.join();
  const some = cards.length > 0;
  // Keep the cards live while the page is open: re-read every minute.
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        const j = await (await fetch("/api/market-read", { cache: "no-store" })).json();
        if (!dead && j.ok && Array.isArray(j.cards)) {
          setCards((j.cards as ReadCard[]).filter((c) => wanted.includes(c.kind)));
        }
      } catch {}
    };
    const poll = setInterval(pull, some ? 60_000 : 8_000);
    return () => {
      dead = true;
      clearInterval(poll);
    };
  }, [some, wanted]);
  if (!some)
    return quiet ? null : (
      <div role="status">
        <p className="muted" style={{ textAlign: "center", margin: "0 0 16px", fontSize: 14 }}>
          Reading today&apos;s news, filings and trades. This can take a few minutes.
        </p>
        <div className="readgrid" aria-hidden="true">
          {[0, 1, 2].slice(0, max).map((i) => (
            <div key={i} className="readwait" />
          ))}
        </div>
      </div>
    );
  return (
    <>
      <div className="readgrid">
        {cards.slice(0, max).map((c) => (
          <Card key={c.id} c={c} onShare={() => setOpen(c)} />
        ))}
      </div>
      {open && <ShareModal c={open} onClose={() => setOpen(null)} />}
    </>
  );
}
