import Icon from "@/components/Icon";

/** What a trade panel shows where trading is off for the visitor's region: same white card, no extra label. */
export default function GeoBlocked({ what = "Trading", note = "You can still view the basket and verify every tx onchain." }: { what?: string; note?: string }) {
  return (
    <section className="card pad" style={{ display: "grid", justifyItems: "center", textAlign: "center", gap: 10, padding: "36px 24px" }}>
      <div className="step-icon">
        <Icon name="ph-globe" size={22} />
      </div>
      <p style={{ margin: 0, fontWeight: 600 }}>{what} isn&apos;t available in your region.</p>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>{note}</p>
    </section>
  );
}
