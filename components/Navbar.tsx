"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export function LogoMark({ size = 30, inverted = false }: { size?: number; inverted?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill={inverted ? "#fff" : "#0000FF"} />
      <path
        d="M8 18.5l4.5-4.5 3 3L20 12.5M16.5 12.5H20V16"
        fill="none"
        stroke={inverted ? "#0000FF" : "#fff"}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const LINKS: { href: string; label: Key }[] = [
  { href: "/markets", label: "nav.markets" },
  { href: "/borrow", label: "nav.borrow" },
  { href: "/loan", label: "nav.loan" },
  { href: "/agent", label: "nav.agent" },
  { href: "/baskets", label: "nav.baskets" },
  { href: "/stats", label: "nav.stats" },
  { href: "/next", label: "nav.next" },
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
