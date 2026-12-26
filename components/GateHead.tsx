import Link from "next/link";
import type { ReactNode } from "react";

/** Where "How it works" points for each page header. Pages not listed get the docs home. */
const HELP: Record<string, string> = {
  "Buy and rotate": "/docs#baskets",
  Trade: "/docs#baskets",
  Sweep: "/docs#baskets",
  AutoPilot: "/docs#baskets",
  "Loan Guard": "/docs#guard",
  Dashboard: "/docs#portfolio",
  Lending: "/docs#earn",
  "Spend Agent": "/docs#agent",
  "AI Agents": "/docs#agent",
  Communities: "/docs#communities",
  Community: "/docs#communities",
  "Onchain stats": "/docs#contracts",
  Learn: "",
  Loop: "/docs#loop",
};
const NO_HELP = new Set(["Docs"]);

/**
 * Page header: a small label pill, the title, one line of context, and a "How it works" link.
 * `page` renders the title as the page's h1 (feature pages) and shows the first-visit guide; otherwise it is a section h2.
 */
export default function GateHead({
  label,
  title,
  sub,
  page = false,
  help,
  tabs,
}: {
  /** Route code, no longer shown. */
  gate?: string;
  label: string;
  title: ReactNode;
  sub?: ReactNode;
  page?: boolean;
  /** Docs link for "How it works". Defaults by label; pass "" to hide it. */
  help?: string;
  /** A hub's tabs. They sit above the title, so they stay in one place from page to page. On phones the card comes right after them. */
  tabs?: ReactNode;
}) {
  const Title = page ? "h1" : "h2";
  // "How it works" sits under page headings only, not under every section on a page.
  const href = help ?? (!page || NO_HELP.has(label) ? "" : HELP[label] ?? "/docs#borrow");
  return (
    <>
      {tabs}
      <div className={`gate-head${page ? " gate-head-page" : ""}${tabs ? " gate-hub" : ""}`}>
        <Title className="disp gate-title">{title}</Title>
        {sub && !tabs && <p className="gate-sub">{sub}</p>}
        {href && (
          <Link href={href} className="gate-help">
            How it works
          </Link>
        )}
      </div>
    </>
  );
}
