"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ConnectButton from "./ConnectButton";
import { useT } from "./LangProvider";
import type { Key } from "@/lib/i18n";

export function LogoMark({ size = 30, inverted = false }: { size?: number; inverted?: boolean }) {
  const bg = inverted ? "#fff" : "#0000FF";
  const fg = inverted ? "#0000FF" : "#fff";
  // The Dock: three containers stacked like a rising chart. The pink one is the one you borrow against.
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill={bg} />
      <rect x="8" y="38" width="22" height="14" rx="3" fill={fg} />
      <rect x="21" y="24" width="22" height="14" rx="3" fill={fg} opacity=".85" />
      <rect x="34" y="10" width="22" height="14" rx="3" fill="#FEA8CD" />
      <rect x="6" y="55" width="52" height="3" rx="1.5" fill={fg} />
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
