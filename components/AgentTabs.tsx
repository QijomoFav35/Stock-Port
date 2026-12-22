/** Tabs at the top of AI Agents: the Spend Agent budget and the MCP server for any agent. */
import PillTabs from "@/components/PillTabs";

const TABS = [
  { href: "/agent", label: "Spend Agent" },
  { href: "/agents", label: "Connect via MCP" },
];

export default function AgentTabs({ on }: { on: "/agent" | "/agents" }) {
  return <PillTabs label="AI Agents" tabs={TABS} on={on} />;
}
