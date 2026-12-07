/** Tabs at the top of the Dashboard. Everything here is about the connected wallet only. */
import Link from "next/link";

const TABS = [
  { href: "/dashboard", label: "Positions" },
  { href: "/dashboard/activity", label: "Activity" },
];

export default function DashTabs({ on }: { on: "/dashboard" | "/dashboard/activity" }) {
  return (
    <nav aria-label="Dashboard" className="segtabs" style={{ maxWidth: 360 }}>
      {TABS.map((t) => {
        const active = t.href === on;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
