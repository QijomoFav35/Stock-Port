import Link from "next/link";
import Icon from "@/components/Icon";
import FeedbackBox from "@/components/FeedbackBox";
import LangSelect from "@/components/LangSelect";
import ThemePick from "@/components/ThemePick";
import { getT, getTheme } from "@/lib/i18nServer";
import { getTr } from "@/lib/i18nServer";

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
  const tr = await getTr();
  const t = await getT();
  return (
    <footer className="foot">
      <div className="wrap foot-top">
        <div className="foot-brand">
          <span className="wordmark" style={{ fontSize: 15 }}>{tr("Stock Port")}</span>
          <span className="foot-built">
            <Icon name="net-base" size={16} />
            {t("foot.builtOn")}
          </span>
          <a href="https://x.com/0xStockport" target="_blank" rel="noopener noreferrer" className="foot-social" aria-label={tr("Stock Port on X")}>
            <Icon name="ph-x-logo" size={18} />
          </a>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} className="foot-col" aria-label={tr(title)}>
            <div className="foot-head">{tr(title)}</div>
            {links.map(([href, label]) => (
              <Link key={href} href={href}>
                {tr(label)}
              </Link>
            ))}
            {title === "Trust" && <Link href="/privacy">{t("foot.privacy")}</Link>}
            {title === "Trust" && <a href="mailto:support@stockport.pro">{tr("Contact us")}</a>}
          </nav>
        ))}
      </div>
      <div className="wrap foot-bottom">
        <p>{t("foot.disclaimer")}</p>
        <div className="foot-extra">
          {/* Hidden until FEEDBACK_WEBHOOK_URL is set on the server */}
          {process.env.FEEDBACK_WEBHOOK_URL && <FeedbackBox />}
          <div className="foot-picks">
            <LangSelect />
            <ThemePick first={await getTheme()} />
          </div>
        </div>
      </div>
    </footer>
  );
}
