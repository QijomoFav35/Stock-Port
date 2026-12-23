import Link from "next/link";
import BigWordmark from "@/components/BigWordmark";
import Icon from "@/components/Icon";
import FeedbackBox from "@/components/FeedbackBox";
import LangSelect from "@/components/LangSelect";
import { getT, I18N_ON } from "@/lib/i18nServer";

/** Link columns, as on base.org, then the disclaimer. */
const COLUMNS: [string, [string, string][]][] = [
  [
    "Products",
    [
      ["/baskets", "Trade"],
      ["/loop", "Loop"],
      ["/borrow", "Borrow"],
      ["/earn", "Earn"],
      ["/protect", "Loan Guard"],
      ["/markets", "Markets"],
      ["/insights", "Market insights"],
      ["/communities", "Communities"],
      ["/agent", "AI Agents"],
    ],
  ],
  [
    "Resources",
    [
      ["/learn", "Learn"],
      ["/docs", "Docs"],
      ["/#faq", "FAQ"],
      ["/next", "Roadmap"],
    ],
  ],
  [
    "Trust",
    [
      ["/stats", "Onchain stats"],
      ["/risks", "Risks"],
      ["/terms", "Terms"],
    ],
  ],
];

export default async function Footer() {
  const t = await getT();
  return (
    <footer className="foot">
      <div className="wrap foot-top">
        <div className="foot-brand">
          <span className="wordmark" style={{ fontSize: 15 }}>
            Stock Port
          </span>
          <span className="foot-built">
            <Icon name="net-base" size={16} />
            {t("foot.builtOn")}
          </span>
          <a href="https://x.com/0xStockport" target="_blank" rel="noopener noreferrer" className="foot-social" aria-label="Stock Port on X">
            <Icon name="ph-x-logo" size={18} />
          </a>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} className="foot-col" aria-label={title}>
            <div className="foot-head">{title}</div>
            {links.map(([href, label]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
            {title === "Trust" && <Link href="/privacy">{t("foot.privacy")}</Link>}
            {title === "Trust" && <a href="mailto:support@stockport.pro">Contact us</a>}
          </nav>
        ))}
      </div>
      <div className="wrap foot-bottom">
        <p>{t("foot.disclaimer")}</p>
        <div className="foot-extra">
          {/* Hidden until FEEDBACK_WEBHOOK_URL is set on the server */}
          {process.env.FEEDBACK_WEBHOOK_URL && <FeedbackBox />}
          {I18N_ON && <LangSelect />}
        </div>
      </div>
      <BigWordmark />
    </footer>
  );
}
