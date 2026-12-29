"use client";
/** Share PNL: the card, its look, and ways to send it. The dollar amount is off until the person turns it on. */
import { useEffect, useState } from "react";
import { AssetSheet } from "@/components/AssetPanel";
import Icon from "@/components/Icon";
import { perpTicker, type PerpPosition } from "@/lib/perps";
import type { PerpTrade } from "@/lib/perpTrades";
import { CARD_STYLES, type CardStyle } from "@/lib/pnlStyles";
import { useTr } from "@/components/LangProvider";

export type Shared = { trade: PerpTrade; position?: undefined } | { position: PerpPosition; who: string; trade?: undefined };
const KEY = "sp_card_style";

export default function SharePnl({ of, title = "Share PNL", onClose }: { of: Shared; title?: string; onClose: () => void }) {
  const tr = useTr();
  const [style, setStyle] = useState<CardStyle>(() => {
    try {
      const k = localStorage.getItem(KEY);
      return k && Object.hasOwn(CARD_STYLES, k) ? (k as CardStyle) : "port";
    } catch {
      return "port";
    }
  });
  const [showUsd, setShowUsd] = useState(false);
  const [said, setSaid] = useState("");
  // One moment for an open position, so the picture you see is the picture you send.
  const [at] = useState(() => Date.now());
  const look = `style=${style}${showUsd ? "&usd=1" : ""}`;
  const src = of.trade ? `/trade/${of.trade.id}/image?${look}` : `/api/perps/card?who=${of.who}&id=${of.position.id}&${look}&at=${at}`;
  const [img, setImg] = useState<{ src: string; url?: string; blob?: Blob }>({ src: "" });

  useEffect(() => {
    let dead = false;
    let url: string | undefined;
    fetch(src)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((blob) => {
        if (dead) return;
        url = URL.createObjectURL(blob);
        setImg({ src, url, blob });
      })
      .catch(() => !dead && setImg({ src }));
    return () => {
      dead = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);

  const ready = img.src === src ? img.blob : undefined;
  const failed = img.src === src && !img.blob;
  const s = of.trade ?? of.position;
  const what = `${s.side === "long" ? "Long" : "Short"} ${perpTicker(s.symbol)} ${Number(s.lev.toFixed(1))}x`;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = of.trade ? `${origin}/trade/${of.trade.id}?${look}` : `${origin}/perps?stock=${s.symbol}`;
  const text = of.trade ? `${what}: ${of.trade.roe < 0 ? "−" : "+"}${Math.abs(of.trade.roe).toFixed(2)}% on @0xStockport` : `${what} on @0xStockport`;
  const name = `stockport-${perpTicker(s.symbol).toLowerCase()}-${s.side}.png`;
  const say = (t: string) => {
    setSaid(t);
    setTimeout(() => setSaid(""), 2_500);
  };
  const file = () => (ready ? new File([ready], name, { type: "image/png" }) : undefined);
  const canSend = typeof navigator !== "undefined" && !!navigator.canShare && !!ready && navigator.canShare({ files: [file()!] }) && matchMedia("(pointer: coarse)").matches;
  const save = () => {
    if (!img.url) return;
    const a = document.createElement("a");
    a.href = img.url;
    a.download = name;
    a.click();
    say("Saved");
  };
  const copy = async () => {
    if (!ready) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": ready })]);
      say("Image copied");
    } catch {
      save();
    }
  };

  return (
    <AssetSheet title={title} onClose={onClose}>
      <div className="pnl-card" aria-busy={!ready && !failed}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img.url && <img src={img.url} width={1200} height={630} alt={tr(`${what} PNL card`)} style={{ opacity: ready ? 1 : 0.55 }} />}
        {failed && <span>{tr("The card didn't load. Close this and try again.")}</span>}
      </div>
      <div className="pnl-opts">
        <div role="radiogroup" aria-label={tr("Card style")} className="pnl-styles">
          {(Object.keys(CARD_STYLES) as CardStyle[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={k === style}
              onClick={() => {
                setStyle(k);
                try {
                  localStorage.setItem(KEY, k);
                } catch {}
              }}
            >
              <i style={{ background: CARD_STYLES[k].back }} aria-hidden="true" />
              {tr(CARD_STYLES[k].name)}
            </button>
          ))}
        </div>
        <label className="ax-check px-check">
          <input type="checkbox" checked={showUsd} onChange={(e) => setShowUsd(e.target.checked)} />
          <span>{tr("Show amount in USD")}</span>
        </label>
      </div>
      <div className="pnl-send">
        {canSend ? (
          <button type="button" className="btn btn-blue" onClick={() => navigator.share({ files: [file()!], text: `${text} ${link}` }).catch(() => {})}>{tr("Share")}</button>
        ) : (
          <a className="btn btn-blue" href={`https://x.com/intent/post?${new URLSearchParams({ text, url: link })}`} target="_blank" rel="noreferrer">
            <Icon name="ph-x-logo" size={18} />{tr("Post on X")}</a>
        )}
        <button type="button" className="btn btn-ghost" disabled={!ready} onClick={copy}>{tr("Copy image")}</button>
        <button type="button" className="btn btn-ghost" disabled={!ready} onClick={save}>{tr("Save image")}</button>
        {of.trade && (
          <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(link).then(() => say("Link copied"), () => {})}>{tr("Copy link")}</button>
        )}
      </div>
      <p className="px-note" role="status">
        {tr(said) || (of.trade ? tr("Anyone with the link can see this trade on Base, including the wallet that made it.") : tr("To show the card on X, copy the image and paste it into your post."))}
      </p>
    </AssetSheet>
  );
}
