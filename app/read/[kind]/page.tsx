/** /read/<kind>: share page for one Market read card. X and other apps show the live card image as the preview. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getReadCard } from "@/lib/marketRead";
import { isReadId } from "@/lib/readCards";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ kind: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  if (!isReadId(kind)) return {};
  const r = await getReadCard(kind);
  const title = r ? r.card.headline : "Market insights";
  const img = `/read/${kind}/image`;
  return {
    metadataBase: process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : undefined,
    title: `${title} · Stock Port`,
    description: r?.card.line,
    openGraph: { title, description: r?.card.line, images: [{ url: img, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description: r?.card.line, images: [img] },
  };
}

export default async function ReadPage({ params }: Props) {
  const { kind } = await params;
  if (!isReadId(kind)) notFound();
  const r = await getReadCard(kind);
  return (
    <main className="wrap" style={{ maxWidth: 760, paddingTop: 56, paddingBottom: 48 }}>
      {r ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/read/${kind}/image`} alt={`${r.card.tag}: ${r.card.headline}`} style={{ width: "100%", borderRadius: 24, border: "1px solid var(--line)", display: "block" }} />
      ) : (
        <p className="muted">This signal isn&apos;t showing right now. The market moved since it was shared.</p>
      )}
      <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
        <Link className="btn btn-blue" href="/insights">
          See all market insights
        </Link>
        {r?.card.cta && (
          <Link className="btn btn-ghost" href={r.card.cta.href}>
            {r.card.cta.label}
          </Link>
        )}
      </div>
    </main>
  );
}
