/** Tabs at the top of Lending: Earn (lend USDC) and Borrow (USDC against stocks). */
import Link from "next/link";

const TABS = [
  { id: "earn", href: "/borrow?tab=earn", label: "Earn" },
  { id: "borrow", href: "/borrow", label: "Borrow" },
] as const;

export default function LendTabs({ on }: { on: "earn" | "borrow" }) {
  return (
    <nav aria-label="Lending" style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--raised)", margin: "0 auto 20px", width: "100%", maxWidth: 360 }}>
      {TABS.map((t) => {
        const active = t.id === on;
        return (
          <Link
            key={t.id}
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
