"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export function LogoMark({ size = 30, inverted = false }: { size?: number; inverted?: boolean }) {
  // Stock Port SP: the P bowl wraps around the S.
  const tile = inverted ? "#fff" : "#0000FF";
  const s = inverted ? "#0000FF" : "#fff";
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <rect width="200" height="200" rx="46" fill={tile} />
      <g transform="translate(100 100) scale(.78) translate(-107 -125)" fill="none" strokeWidth="24">
        <path d="M150 50 H78 A22 22 0 0 0 78 94 H118 A22 22 0 0 1 118 138 H44" stroke={s} strokeLinecap="round" />
        <path d="M170 98 V116 A52 52 0 0 1 118 168 H52" stroke="#FEA8CD" />
        <path d="M52 156 V212" stroke="#FEA8CD" />
      </g>
    </svg>
  );
}

const LINKS: { href: string; label: Key }[] = [
  { href: "/borrow", label: "nav.borrow" },
  { href: "/loan", label: "nav.loan" },
  { href: "/agent", label: "nav.agent" },
  { href: "/baskets", label: "nav.baskets" },
  { href: "/crews", label: "nav.crews" },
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
