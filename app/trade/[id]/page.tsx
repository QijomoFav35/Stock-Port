/** /trade/<id>: the page behind a shared PNL card. X and other apps show the card as the preview. */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { usd } from "@/lib/format";
import { perpTicker } from "@/lib/perps";
import { sharedTrade } from "@/lib/perpProof";
import { cardStyle } from "@/lib/pnlStyles";
import type { PerpTrade } from "@/lib/perpTrades";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ style?: string | string[]; usd?: string | string[] }> };
const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
const roe = (t: PerpTrade) => `${t.roe < 0 ? "−" : "+"}${Math.abs(t.roe).toFixed(2)}%`;
const headline = (t: PerpTrade) => `${t.side === "long" ? "Long" : "Short"} ${perpTicker(t.symbol)} ${Number(t.lev.toFixed(1))}x: ${roe(t)}`;
const image = async ({ params, searchParams }: Props) => {
  const q = await searchParams;
  return `/trade/${(await params).id}/image?style=${cardStyle(one(q.style))}${one(q.usd) === "1" ? "&usd=1" : ""}`;
};

export async function generateMetadata(p: Props): Promise<Metadata> {
  const t = await sharedTrade((await p.params).id);
  if (!t) return {};
  const title = headline(t);
  const description = `Entry ${usd(t.entry)}, exit ${usd(t.exit)}. Stock perps on Base.`;
  const img = await image(p);
  return {
    metadataBase: process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : undefined,
    title: `${title} · Stock Port`,
    description,
    robots: { index: false },
    openGraph: { title, description, images: [{ url: img, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", site: "@0xStockport", title, description, images: [img] },
  };
}

export default async function TradePage(p: Props) {
  const t = await sharedTrade((await p.params).id);
  if (!t) notFound();
  return (
    <main className="wrap" style={{ maxWidth: 860, paddingTop: 48, paddingBottom: 56 }}>
      <h1 className="sr-only">{headline(t)}</h1>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={await image(p)} width={1200} height={630} alt={`${headline(t)}. Entry ${usd(t.entry)}, exit ${usd(t.exit)}.`} style={{ width: "100%", height: "auto", borderRadius: 24, border: "1px solid var(--line)", display: "block" }} />
      <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
        <Link className="btn btn-blue" href={`/perps?stock=${t.symbol}`}>
          Trade {perpTicker(t.symbol)}
        </Link>
        <a className="btn btn-ghost" href={`https://basescan.org/tx/${t.id.slice(0, 66)}`} target="_blank" rel="noreferrer">
          View on Basescan
        </a>
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 18 }}>
        One trade says nothing about the next one. With leverage you can lose your whole margin. Not financial advice.
      </p>
    </main>
  );
}
