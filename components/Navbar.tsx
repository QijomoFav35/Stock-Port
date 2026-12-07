"use client";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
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
  { href: "/borrow", label: "nav.borrow", icon: "ph-receipt" },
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
  { href: "/communities", label: "nav.crews", icon: "ph-sparkle" },
  { href: "/agent", label: "nav.agents", icon: "sp-agent" },
  { href: "/dashboard", label: "nav.loan", icon: "ph-squares-four" },
  { href: "/learn", label: "nav.learn", icon: "ph-book" },
  { href: "/stats", label: "nav.stats", icon: "ph-eye" },
];
const TABS = ["/markets", "/baskets", "/loop", "/borrow"];

const DESK = [...LINKS.filter((l) => l.href !== "/markets" && l.href !== "/agent"), LINKS.find((l) => l.href === "/markets")!, LINKS.find((l) => l.href === "/agent")!];

/** Dashboard covers its tabs (positions, activity). */
const isOn = (path: string, href: string) => path === href || (href === "/agent" && path === "/agents") || (href === "/borrow" && path === "/earn") || ((href === "/dashboard" || href === "/learn") && path.startsWith(href + "/"));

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
            <Link key={l.href} href={l.href} className={isOn(path, l.href) ? "on" : undefined} aria-current={isOn(path, l.href) ? "page" : undefined}>
              {t(l.label)}
            </Link>
          ))}
          {/* Tablets: Markets as an icon when its text link is hidden. Phones: Dashboard as an icon (Markets is a tab). */}
          <Link href="/markets" className={`mkt-icon${path === "/markets" ? " on" : ""}`} aria-label={t("nav.markets")} title={t("nav.markets")}>
            <Icon name="ph-chart-line-up" size={20} />
          </Link>
          <Link href="/dashboard" className={`dash-icon${isOn(path, "/dashboard") ? " on" : ""}`} aria-label={t("nav.loan")} title={t("nav.loan")}>
            <Icon name="ph-squares-four" size={20} />
          </Link>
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
