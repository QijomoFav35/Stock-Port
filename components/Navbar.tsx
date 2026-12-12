"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
import { openTerminal } from "@/lib/terminalBus";
import Icon from "./Icon";
import type { IconName } from "@/lib/icons";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export function LogoMark({ size = 30, inverted = false }: { size?: number; inverted?: boolean }) {
  // Stock Port tail fin: an airline tail whose front edge is a rising price line.
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="20 20 166 166" aria-hidden="true">
      <defs>
        <mask id={`fin${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
          <rect width="200" height="200" fill="#fff" />
          <path d="M40 200 L130 0" stroke="#000" strokeWidth="7" />
          <path d="M70 200 L160 0" stroke="#000" strokeWidth="7" />
        </mask>
      </defs>
      <path d="M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z" fill={inverted ? "#fff" : "#0000FF"} mask={`url(#fin${id})`} />
    </svg>
  );
}

/** desk: top bar only. Phones get five tabs (Apple's 3 to 5 rule): four here plus More, which holds MORE below. */
const LINKS: { href: string; label: Key; icon: IconName; desk?: boolean }[] = [
  { href: "/dashboard", label: "nav.loan", icon: "ph-squares-four", desk: true },
  { href: "/markets", label: "nav.markets", icon: "ph-chart-line-up" },
  { href: "/baskets", label: "nav.baskets", icon: "ph-scales" },
  { href: "/loop", label: "nav.loop", icon: "ph-lightning" },
  { href: "/earn", label: "nav.borrow", icon: "ph-receipt" },
  { href: "/communities", label: "nav.crews", icon: "ph-sparkle" },
  { href: "/agent", label: "nav.agents", icon: "sp-agent" },
];

/** Small looping motion per tab icon (see "Tab icon motion" in globals.css). */
const ANIM: Partial<Record<IconName, string>> = {
  "ph-chart-line-up": "anim-chart",
  "ph-scales": "anim-scales",
  "ph-lightning": "anim-bolt",
  "ph-receipt": "anim-lift",
  "ph-dots-three": "anim-lift",
  "ph-sparkle": "anim-twinkle",
  "sp-agent": "anim-lift",
  "ph-squares-four": "anim-pulse",
  "ph-book": "anim-tilt",
  "ph-eye": "anim-blink",
};

/** A tab icon with its motion. The bolt also gets a blue and white shine inside it. */
function TabIcon({ name }: { name: IconName }) {
  const anim = ANIM[name];
  if (name !== "ph-lightning") return <Icon name={name} size={22} className={anim} />;
  return (
    <span className="ic bolt" style={{ width: 22, height: 22 }} aria-hidden="true">
      <span className="bolt-fill" />
      <Icon name={name} size={22} className={anim} />
    </span>
  );
}

/** Phones: what the More tab opens, as a bottom sheet. */
const MORE: { href: string; label: Key; icon: IconName }[] = [
  { href: "/dashboard/swap", label: "nav.swap", icon: "ph-arrows-left-right" },
  { href: "/communities", label: "nav.crews", icon: "ph-sparkle" },
  { href: "/agent", label: "nav.agents", icon: "sp-agent" },
  { href: "/dashboard", label: "nav.loan", icon: "ph-squares-four" },
  { href: "/learn", label: "nav.learn", icon: "ph-book" },
  { href: "/stats", label: "nav.stats", icon: "ph-eye" },
];
const TABS = ["/markets", "/baskets", "/loop", "/earn"];

/** Desktop: the five things people come to do, then More, then Dashboard next to Connect. */
const DESK: { href: string; label: Key }[] = [
  { href: "/markets", label: "nav.markets" },
  { href: "/baskets", label: "nav.baskets" },
  { href: "/borrow", label: "nav.borrowShort" },
  { href: "/earn", label: "nav.earn" },
  { href: "/loop", label: "nav.loop" },
];
const DESK_MORE: { href: string; label: Key }[] = [
  { href: "/dashboard/swap", label: "nav.swap" },
  { href: "/communities", label: "nav.crews" },
  { href: "/agent", label: "nav.agents" },
  { href: "/learn", label: "nav.learn" },
  { href: "/stats", label: "nav.stats" },
  { href: "/docs", label: "nav.docs" },
];
const deskOn = (path: string, href: string) =>
  path === href || path.startsWith(href + "/") || (href === "/agent" && path.startsWith("/agents"));

/** Desktop More menu: opens on click, closes on Escape, outside click or page change. */
function DeskMore({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const on = !path.startsWith("/dashboard") && DESK_MORE.some((m) => deskOn(path, m.href));
  return (
    <div className="desk-more" ref={box}>
      <button type="button" className={on ? "on" : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {t("nav.more")}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}>
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="desk-more-menu" role="menu">
          {DESK_MORE.map((m) => (
            <Link key={m.href} role="menuitem" href={m.href} className={deskOn(path, m.href) ? "on" : undefined} aria-current={deskOn(path, m.href) ? "page" : undefined}>
              {t(m.label)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Dashboard covers its tabs (positions, activity). */
const isOn = (path: string, href: string) => path === href || (href === "/agent" && path === "/agents") || (href === "/earn" && path === "/borrow") || ((href === "/dashboard" || href === "/learn") && path.startsWith(href + "/"));

export default function Navbar() {
  const path = usePathname();
  const t = useT();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const moreOn = MORE.some((m) => isOn(path, m.href) || path.startsWith(m.href + "/"));
  return (
    <>
    <nav
      className="topbar"
    >
      <div className="wrap" style={{ height: 68, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 12, color: "var(--ink)" }}>
          <LogoMark />
          <span className="wordmark nowrap">Stock Port</span>
        </Link>
        <div className="navlinks" style={{ display: "flex", alignItems: "center", gap: 30, fontSize: 15, fontWeight: 600 }}>
          {DESK.map((l) => (
            <Link key={l.href} href={l.href} className={deskOn(path, l.href) ? "on" : undefined} aria-current={deskOn(path, l.href) ? "page" : undefined}>
              {t(l.label)}
            </Link>
          ))}
          <DeskMore path={path} />
          <Link href="/dashboard" className={`desk-dash${deskOn(path, "/dashboard") ? " on" : ""}`} aria-current={deskOn(path, "/dashboard") ? "page" : undefined}>
            {t("nav.loan")}
          </Link>
          {/* Tablets: Markets as an icon when its text link is hidden. Phones: Dashboard as an icon (Markets is a tab). */}
          <Link href="/markets" className={`mkt-icon${path === "/markets" ? " on" : ""}`} aria-label={t("nav.markets")} title={t("nav.markets")}>
            <Icon name="ph-chart-line-up" size={20} />
          </Link>
          <Link href="/dashboard" className={`dash-icon${isOn(path, "/dashboard") ? " on" : ""}`} aria-label={t("nav.loan")} title={t("nav.loan")}>
            <Icon name="ph-squares-four" size={20} />
          </Link>
          {/* The home page has the big Ask box; every other page gets this quiet pill (also Cmd/Ctrl+K). */}
          {path !== "/" && (
            <button type="button" className="ask-pill" data-term-keep onClick={() => openTerminal()} aria-label="Ask Stock Port (Cmd or Ctrl + K)">
              Ask <kbd>⌘K</kbd>
            </button>
          )}
          <ConnectButton />
        </div>
      </div>
    </nav>
      {/* Phones: the links above are hidden, so show them as a bottom tab bar, in thumb reach. */}
      <nav className="mnav" aria-label="Pages">
        {LINKS.filter((l) => TABS.includes(l.href)).map((l) => (
          <Link key={l.href} href={l.href} className={isOn(path, l.href) ? "on" : undefined} aria-current={isOn(path, l.href) ? "page" : undefined}>
            <TabIcon name={l.icon} />
            <span>{t(l.label)}</span>
          </Link>
        ))}
        <button type="button" className={moreOn || more ? "on" : undefined} aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)}>
          <TabIcon name="ph-dots-three" />
          <span>{t("nav.more")}</span>
        </button>
      </nav>
      {more && (
        <div className="sheet-back more-back" role="presentation" onClick={() => setMore(false)}>
          <div className="sheet more-sheet" role="dialog" aria-modal="true" aria-label={t("nav.more")} onClick={(e) => e.stopPropagation()}>
            <div className="more-grab" aria-hidden="true" />
            <nav className="more-list" aria-label={t("nav.more")}>
              {MORE.map((m) => (
                <Link key={m.href} href={m.href} className={isOn(path, m.href) ? "on" : undefined} aria-current={isOn(path, m.href) ? "page" : undefined}>
                  <TabIcon name={m.icon} />
                  <span>{t(m.label)}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
