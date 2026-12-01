/** /read/<kind>: share page for one Market read card. X and other apps show the live card image as the preview. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getReadCard } from "@/lib/marketRead";
import { isReadKind } from "@/lib/readCards";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ kind: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind } = await params;
  if (!isReadKind(kind)) return {};
  const r = await getReadCard(kind);
  const title = r ? `${r.card.tag.replace(/^[^A-Za-z]+/, "")}: ${r.card.headline}` : "Market read";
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
  if (!isReadKind(kind)) notFound();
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
        <Link className="btn btn-blue" href="/baskets">
          See the full Market read
        </Link>
        <Link className="btn btn-ghost" href="/borrow">
          Borrow against stocks
        </Link>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
        Live from Base onchain prices, Aave and the crypto Fear &amp; Greed index. Rule-based, not a prediction. Not financial advice.
      </p>
    </main>
  );
}
