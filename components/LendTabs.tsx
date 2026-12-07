/** Tabs at the top of Lending: Earn (lend USDC) and Borrow (USDC against stocks). */
import Link from "next/link";

const TABS = [
  { id: "earn", href: "/earn", label: "Earn" },
  { id: "borrow", href: "/borrow", label: "Borrow" },
] as const;

export default function LendTabs({ on }: { on: "earn" | "borrow" }) {
  return (
    <nav aria-label="Lending" className="segtabs" style={{ maxWidth: 360 }}>
      {TABS.map((t) => {
        const active = t.id === on;
        return (
          <Link
            key={t.id}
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
