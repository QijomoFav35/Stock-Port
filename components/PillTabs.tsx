/** The pill row at the top of a group of pages. */
import Link from "next/link";

export default function PillTabs({ label, tabs, on }: { label: string; tabs: { href: string; label: string }[]; on: string }) {
  return (
    <nav aria-label={label} className="pilltabs">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} prefetch aria-current={t.href === on ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
