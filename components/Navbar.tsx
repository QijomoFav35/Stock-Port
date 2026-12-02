"use client";
import Link from "next/link";
import { useId } from "react";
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

const LINKS: { href: string; label: Key; icon: IconName }[] = [
  { href: "/dashboard", label: "nav.loan", icon: "ph-chart-line-up" },
  { href: "/baskets", label: "nav.baskets", icon: "ph-scales" },
  { href: "/borrow", label: "nav.borrow", icon: "ph-wallet" },
  { href: "/crews", label: "nav.crews", icon: "ph-sparkle" },
  { href: "/agent", label: "nav.agent", icon: "ph-robot" },
];

/** Dashboard covers its tabs (positions, activity). */
const isOn = (path: string, href: string) => path === href || (href === "/dashboard" && path.startsWith("/dashboard/"));

export default function Navbar() {
  const path = usePathname();
  const t = useT();
  return (
    <>
    <nav
      style={{
        position: "sticky",
        top: 0,
        zIndex: 20,
        background: "rgba(255,255,255,.82)",
        backdropFilter: "saturate(180%) blur(20px)",
        WebkitBackdropFilter: "saturate(180%) blur(20px)",
        borderBottom: "1px solid var(--line)",
      }}
    >
      <div className="wrap" style={{ height: 68, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 12, color: "var(--ink)" }}>
          <LogoMark />
          <span className="wordmark nowrap">Stock Port</span>
        </Link>
        <div className="navlinks" style={{ display: "flex", alignItems: "center", gap: 30, fontSize: 15, fontWeight: 600 }}>
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} style={{ color: isOn(path, l.href) ? "var(--ink)" : "var(--g60)" }}>
              {t(l.label)}
            </Link>
          ))}
          <ConnectButton />
        </div>
      </div>
    </nav>
      {/* Phones: the links above are hidden, so show them as a bottom tab bar, in thumb reach. */}
      <nav className="mnav" aria-label="Pages">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={isOn(path, l.href) ? "on" : undefined} aria-current={isOn(path, l.href) ? "page" : undefined}>
            <Icon name={l.icon} size={22} />
            <span>{l.label === "nav.agent" ? "Agent" : t(l.label)}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
