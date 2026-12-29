import Icon from "@/components/Icon";
import type { IconName } from "@/lib/icons";
import { DRIFT_GUARD_ON, NAV_DRIFT_MAX_PCT } from "@/lib/peg";
import { getTr } from "@/lib/i18nServer";

/** Only rules the code enforces today are listed, so none needs a status badge. */
const RULES: { icon: IconName; title: string; body: string; live: boolean }[] = [
  { icon: "ph-wallet", title: "Self-custody", body: "Buys land in your wallet. Loan Guard and AutoPilot hold only what you deposit, in no-owner contracts you can exit anytime.", live: true },
  { icon: "ph-shield-check", title: "No unlimited approvals", body: "You approve the amount you trade, or at most your balance of that stock.", live: true },
  {
    icon: "ph-scales",
    title: `${NAV_DRIFT_MAX_PCT}% NAV drift guard`,
    body: `Buys pause when a pool trades more than ${NAV_DRIFT_MAX_PCT}% away from its reference price.`,
    live: DRIFT_GUARD_ON,
  },
  { icon: "ph-eye", title: "Verified contracts only", body: "Every call is checked against an allowlist before your wallet opens.", live: true },
];

export default async function Guardrails() {
  const tr = await getTr();
  return (
    <div className="card pad">
      <div className="card-title">{tr("Guardrails")}</div>
      <div style={{ display: "grid", gap: 14, columnGap: 32, marginTop: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
        {RULES.filter((r) => r.live).map((r) => (
          <div key={r.title} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <span style={{ color: "var(--blue)", marginTop: 2 }}>
              <Icon name={r.icon} size={20} />
            </span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{tr(r.title)}</div>
              <div style={{ fontSize: 14, color: "var(--g60)", marginTop: 2 }}>{tr(r.body)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
