/** Tabs at the top of Portfolio. Everything here is about the connected wallet only. */
import PillTabs from "@/components/PillTabs";

const TABS = [
  { href: "/dashboard", label: "Positions" },
  { href: "/dashboard/activity", label: "Activity" },
  { href: "/dashboard/swap", label: "Swap" },
];

export default function DashTabs({ on }: { on: "/dashboard" | "/dashboard/activity" | "/dashboard/swap" }) {
  return <PillTabs label="Portfolio" tabs={TABS} on={on} />;
}
