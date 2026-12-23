/** Everything about loans and lending, one page each: borrow, loop, earn, protect. */
import PillTabs from "@/components/PillTabs";

const TABS = [
  { href: "/borrow", label: "Borrow" },
  { href: "/loop", label: "Loop" },
  { href: "/earn", label: "Earn" },
  { href: "/protect", label: "Loan Guard" },
];

export default function LendTabs({ on }: { on: "/borrow" | "/loop" | "/earn" | "/protect" }) {
  return <PillTabs label="Borrow and earn" tabs={TABS} on={on} />;
}
