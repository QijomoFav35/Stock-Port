import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import { notFound } from "next/navigation";
import GateHead from "@/components/GateHead";
import { GUIDES, guideBySlug } from "@/lib/learn";
import { getTr } from "@/lib/i18nServer";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: Props) {
  const g = guideBySlug((await params).slug);
  return g ? { title: `${g.title} · Learn · Stock Port`, description: g.summary } : {};
}

export default async function GuidePage({ params }: Props) {
  const tr = await getTr();
  const g = guideBySlug((await params).slug);
  if (!g) notFound();
  const i = GUIDES.indexOf(g);
  const next = GUIDES[i + 1];
  return (
    <main className="glowbg">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          headline: g.title,
          description: g.summary,
          url: `${SITE_URL}/learn/${g.slug}`,
          publisher: { "@type": "Organization", name: "Stock Port", url: SITE_URL },
        }}
      />
      <article className="wrap sec-page" style={{ paddingBottom: 64, maxWidth: 720 }}>
        <GateHead page gate="L1" label="Learn" help="" title={g.title} sub={`${g.minutes} min read · ${g.summary}`} />
        <div className="card pad learn-body">
          {g.sections.map((s) => (
            <section key={s.h}>
              <h2>{tr(s.h)}</h2>
              {s.p.map((p) => (
                <p key={p}>{tr(p)}</p>
              ))}
            </section>
          ))}
          <div className="learn-cta">
            <Link href={g.cta.href} className="btn btn-blue">
              {tr(g.cta.label)}
            </Link>
            {next ? (
              <Link href={`/learn/${next.slug}`} className="btn btn-ghost">{tr.rich("Next: {0}", next.title)}</Link>
            ) : (
              <Link href="/learn" className="btn btn-ghost">{tr("All guides")}</Link>
            )}
          </div>
        </div>
      </article>
    </main>
  );
}
