import Link from "next/link";
import Icon from "@/components/Icon";
import FeedbackBox from "@/components/FeedbackBox";
import LangSelect from "@/components/LangSelect";
import { getT, I18N_ON } from "@/lib/i18nServer";

export default async function Footer() {
  const t = await getT();
  return (
    <footer style={{ borderTop: "1px solid var(--line)", marginTop: 48 }}>
      <div
        className="wrap"
        style={{
          padding: "32px 24px 48px",
          fontSize: 13,
          color: "var(--g60)",
          display: "flex",
          justifyContent: "space-between",
          gap: 24,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <span style={{ maxWidth: 720 }}>{t("foot.disclaimer")}</span>
        <span style={{ display: "grid", gap: 8, justifyItems: "end" }} className="foot-links">
          <span className="nowrap" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Icon name="net-base" size={16} />
            {t("foot.builtOn")}
          </span>
          <span style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <Link href="/learn">Learn</Link>
            <Link href="/agent">Spend Agent</Link>
            <Link href="/#faq">FAQ</Link>
            <Link href="/stats">Onchain stats</Link>
            <Link href="/docs">Docs</Link>
            <Link href="/agents">AI agents</Link>
            <Link href="/risks">Risks</Link>
            <Link href="/privacy">{t("foot.privacy")}</Link>
            {/* Hidden until FEEDBACK_WEBHOOK_URL is set on the server */}
            {process.env.FEEDBACK_WEBHOOK_URL && <FeedbackBox />}
          </span>
          {I18N_ON && <LangSelect />}
        </span>
      </div>
    </footer>
  );
}
