/** Tabs at the top of AI Agents: the Spend Agent budget and the MCP server for any agent. */
import Link from "next/link";

const TABS = [
  { href: "/agent", label: "Spend Agent" },
  { href: "/agents", label: "Connect via MCP" },
];

export default function AgentTabs({ on }: { on: "/agent" | "/agents" }) {
  return (
    <nav aria-label="AI Agents" style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "var(--raised)", margin: "0 auto 20px", width: "100%", maxWidth: 380 }}>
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
              whiteSpace: "nowrap",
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
