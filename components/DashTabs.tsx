/** Tabs at the top of the Dashboard. Everything here is about the connected wallet only. */
import Link from "next/link";

const TABS = [
  { href: "/dashboard", label: "My positions" },
  { href: "/dashboard/activity", label: "My activity" },
];

export default function DashTabs({ on }: { on: "/dashboard" | "/dashboard/activity" }) {
  return (
    <nav aria-label="Dashboard" style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--raised)", marginBottom: 20, maxWidth: 420 }}>
      {TABS.map((t) => {
        const active = t.href === on;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            style={{
              flex: 1,
              textAlign: "center",
              padding: "9px 14px",
              borderRadius: 999,
              fontWeight: 600,
              fontSize: 15,
              background: active ? "#fff" : "transparent",
              color: active ? "var(--ink)" : "var(--g60)",
              boxShadow: active ? "0 1px 2px rgba(10,11,13,.08)" : "none",
            }}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
