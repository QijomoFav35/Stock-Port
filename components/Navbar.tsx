"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import ConnectSlot from "./ConnectSlot";
import MobileMenu from "./MobileMenu";
import Icon from "./Icon";
import type { IconName } from "@/lib/icons";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";
import { MENU, menuHref } from "@/lib/menu";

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

/** Phones get five tabs: these four, then the menu (components/MobileMenu.tsx). */
const TABS: { href: string; label: Key; icon: IconName }[] = [
  { href: "/markets", label: "nav.markets", icon: "ph-chart-line-up" },
  { href: "/baskets", label: "nav.baskets", icon: "ph-scales" },
  { href: "/loop", label: "nav.loop", icon: "ph-lightning" },
  { href: "/earn", label: "nav.borrow", icon: "ph-receipt" },
];

/** Small looping motion per tab icon (see "Tab icon motion" in globals.css). */
const ANIM: Partial<Record<IconName, string>> = {
  "ph-chart-line-up": "anim-chart",
  "ph-scales": "anim-scales",
  "ph-lightning": "anim-bolt",
  "ph-receipt": "anim-lift",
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

/** Desktop: the five things people come to do, then More, then Dashboard next to Connect. */
const DESK: { href: string; label: Key }[] = [
  { href: "/markets", label: "nav.markets" },
  { href: "/baskets", label: "nav.baskets" },
  { href: "/borrow", label: "nav.borrowShort" },
  { href: "/earn", label: "nav.earn" },
  { href: "/loop", label: "nav.loop" },
];
const deskOn = (path: string, href: string) => path === href || path.startsWith(href + "/");

/**
 * Desktop More menu. A mouse opens it by hovering and closes it a moment after leaving, so crossing the gap or a corner
 * doesn't shut it. Touch and keyboard still open it by click. Closes on Escape, outside click or page change.
 */
function DeskMore({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hover = useRef(false); // opened by hovering: the click that often follows must not close it
  const show = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    if (!open) hover.current = true;
    setOpen(true);
  };
  const hide = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 180);
  };
  useEffect(() => {
    clearTimeout(timer.current);
    setOpen(false);
  }, [path]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      if (box.current?.contains(document.activeElement)) btn.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const on = menuHref(path);
  return (
    <div
      className="desk-more"
      ref={box}
      onPointerEnter={show}
      onPointerLeave={hide}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}
    >
      <button
        ref={btn}
        type="button"
        className={on && !path.startsWith("/dashboard") ? "on" : undefined}
        aria-expanded={open}
        aria-controls={open ? "desk-menu" : undefined}
        onClick={() => {
          if (hover.current) hover.current = false;
          else setOpen((v) => !v);
        }}
      >
        {t("nav.more")}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="desk-more-menu" id="desk-menu">
          {MENU.map((g) => (
            <div key={g.title} role="group" aria-label={t(g.title)}>
              <div className="menu-title">{t(g.title)}</div>
              {g.items
                .filter((i) => !i.phoneOnly)
                .map((i) => (
                  <Link key={i.href} href={i.href} prefetch={false} className={on === i.href ? "on" : undefined} aria-current={path === i.href ? "page" : undefined}>
                    <Icon name={i.icon} size={18} />
                    {t(i.label)}
                  </Link>
                ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The Lending tab covers Earn and Borrow. */
const isOn = (path: string, href: string) => deskOn(path, href) || (href === "/earn" && path === "/borrow");

export default function Navbar() {
  const path = usePathname();
  const t = useT();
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
          <ConnectSlot />
        </div>
      </div>
    </nav>
      {/* Phones: the links above are hidden, so show them as a bottom tab bar, in thumb reach. */}
      <nav className="mnav" aria-label="Pages">
        {TABS.map((l) => (
          <Link key={l.href} href={l.href} className={isOn(path, l.href) ? "on" : undefined} aria-current={isOn(path, l.href) ? "page" : undefined}>
            <TabIcon name={l.icon} />
            <span>{t(l.label)}</span>
          </Link>
        ))}
        <MobileMenu path={path} />
      </nav>
    </>
  );
}
