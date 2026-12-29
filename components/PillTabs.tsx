/** The pill row at the top of a group of pages. */
import Link from "next/link";
import Glide from "@/components/Glide";
import { getTr } from "@/lib/i18nServer";

export default async function PillTabs({ label, tabs, on }: { label: string; tabs: { href: string; label: string }[]; on: string }) {
  const tr = await getTr();
  return (
    <nav aria-label={tr(label)} className="pilltabs">
      <Glide id={label} />
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} prefetch aria-current={t.href === on ? "page" : undefined}>
          {tr(t.label)}
        </Link>
      ))}
    </nav>
  );
}
