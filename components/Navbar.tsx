"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export function LogoMark({ size = 30, inverted = false }: { size?: number; inverted?: boolean }) {
  return (
    // The port arch (your way in) with three rising candles inside it.
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill={inverted ? "#fff" : "#0000FF"} />
      <path d="M7 26V14a9 9 0 0 1 18 0v12" fill="none" stroke={inverted ? "#0000FF" : "#fff"} strokeWidth="2.6" strokeLinecap="round" />
      <rect x="11.2" y="17" width="2.4" height="6" rx=".6" fill={inverted ? "#0000FF" : "#fff"} />
      <rect x="14.8" y="14.5" width="2.4" height="8.5" rx=".6" fill={inverted ? "#0000FF" : "#fff"} />
      <rect x="18.4" y="12" width="2.4" height="11" rx=".6" fill={inverted ? "#0000FF" : "#fff"} />
    </svg>
  );
}

const LINKS: { href: string; label: Key }[] = [
  { href: "/borrow", label: "nav.borrow" },
  { href: "/loan", label: "nav.loan" },
  { href: "/agent", label: "nav.agent" },
  { href: "/baskets", label: "nav.baskets" },
  { href: "/squads", label: "nav.squads" },
  { href: "/stats", label: "nav.stats" },
];

export default function Navbar() {
  const path = usePathname();
  const t = useT();
  return (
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
            <Link key={l.href} href={l.href} style={{ color: path === l.href ? "var(--ink)" : "var(--g60)" }}>
              {t(l.label)}
            </Link>
          ))}
          <ConnectButton />
        </div>
      </div>
      {/* Phones: the links above are hidden, so show them as a swipeable row. */}
      <nav className="mnav" aria-label="Pages">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={path === l.href ? "on" : undefined} aria-current={path === l.href ? "page" : undefined}>
            {t(l.label)}
          </Link>
        ))}
      </nav>
    </nav>
  );
}
