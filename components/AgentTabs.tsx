/** Tabs at the top of AI Agents: the Spend Agent budget and the MCP server for any agent. */
import Link from "next/link";

const TABS = [
  { href: "/agent", label: "Spend Agent" },
  { href: "/agents", label: "Connect via MCP" },
];

export default function AgentTabs({ on }: { on: "/agent" | "/agents" }) {
  return (
    <nav aria-label="AI Agents" className="segtabs" style={{ maxWidth: 380 }}>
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
