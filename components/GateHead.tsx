import Link from "next/link";
import type { ReactNode } from "react";
import FirstRun from "@/components/FirstRun";

/** Where "How it works" points for each page header. Pages not listed get the docs home. */
const HELP: Record<string, string> = {
  "Buy and rotate": "/docs#baskets",
  "Loan Guard": "/docs#guard",
  Dashboard: "/docs#borrow",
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
}: {
  /** Route code, no longer shown. */
  gate?: string;
  label: string;
  title: ReactNode;
  sub?: ReactNode;
  page?: boolean;
  /** Docs link for "How it works". Defaults by label; pass "" to hide it. */
  help?: string;
}) {
  const Title = page ? "h1" : "h2";
  const href = help ?? (NO_HELP.has(label) ? "" : HELP[label] ?? "/docs#borrow");
  return (
    <>
      <div className={`gate-head${page ? " gate-head-page" : ""}`}>
        <div className="gate-tag">
          <span>{label}</span>
        </div>
        <Title className="disp gate-title">{title}</Title>
        {sub && <p className="gate-sub">{sub}</p>}
        {href && (
          <Link href={href} className="gate-help">
            How it works
          </Link>
        )}
      </div>
      {page && !NO_HELP.has(label) && <FirstRun />}
    </>
  );
}
