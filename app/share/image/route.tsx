/**
 * GET /share/image?tx=0x..,0x..&dust=1 → 1200×630 PNG share card, built from onchain data.
 * Base Blue background, Base palette only.
 */
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { getShareData, parseTxParam } from "@/lib/share";
import { findBasket } from "@/lib/baskets";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const revalidate = 3600;

let linkCard: Promise<ArrayBuffer> | undefined;

const font = (f: string) => readFile(join(process.cwd(), "app/fonts", f));

/** The Stock Port tail fin, drawn without a mask so the image renderer can draw it: blue fin, two cuts in the tile's colour. */
function Fin({ size, fin, cut }: { size: number; fin: string; cut: string }) {
  return (
    <svg width={size} height={size} viewBox="20 20 166 166">
      <path d="M34 176 L62 128 L76 140 L102 90 L114 100 L136 30 H172 L146 176 Z" fill={fin} />
      <path d="M40 200 L130 0" stroke={cut} strokeWidth="7" />
      <path d="M70 200 L160 0" stroke={cut} strokeWidth="7" />
    </svg>
  );
}

function Brand() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 64, height: 64, borderRadius: 16, background: "#fff" }}>
        <Fin size={40} fin="#0000FF" cut="#fff" />
      </div>
      <div style={{ fontFamily: "Montserrat", fontWeight: 600, fontSize: 28, letterSpacing: 7 }}>STOCK PORT</div>
    </div>
  );
}

const fmtShares = (n: number) => (n >= 1 ? n.toFixed(3) : n.toPrecision(3));

export async function GET(req: NextRequest) {
  const hashes = parseTxParam(req.nextUrl.searchParams.get("tx"));
  const dust = req.nextUrl.searchParams.get("dust") === "1";
  const basket = findBasket(req.nextUrl.searchParams.get("b"));
  const from = findBasket(req.nextUrl.searchParams.get("from"));
  const rotated = !!(basket && from);
  const data = hashes.length ? await getShareData(hashes).catch(() => null) : null;
  const fonts = [
    { name: "Montserrat", data: await font("og-montserrat-700.ttf"), weight: 700 as const, style: "normal" as const },
    { name: "Montserrat", data: await font("og-montserrat-600.ttf"), weight: 600 as const, style: "normal" as const },
    { name: "Inter", data: await font("og-inter-500.ttf"), weight: 500 as const, style: "normal" as const },
  ];

  // The site's own link card: no tx to show, so just who we are. Always the same picture, so it is drawn once.
  if (!data && !rotated) {
    const png = await (linkCard ??= new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "64px 80px",
            background: "#0000FF",
            color: "#fff",
            fontFamily: "Inter",
          }}
        >
          <Brand />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", flexDirection: "column", fontFamily: "Montserrat", fontWeight: 700, fontSize: 84, lineHeight: 1.04, letterSpacing: -2.5 }}>
              <span>Your port of entry</span>
              <span>to tokenized stocks</span>
            </div>
            <div style={{ display: "flex", marginTop: 26, fontSize: 32, color: "rgba(255,255,255,0.78)" }}>Buy from $1, earn and borrow USDC on Base</div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", fontSize: 26, color: "rgba(255,255,255,0.78)" }}>stockport.pro</div>
        </div>
      ),
      { width: 1200, height: 630, fonts },
    )
      .arrayBuffer()
      .catch((e) => {
        linkCard = undefined;
        throw e;
      }));
    return new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });
  }

  const usd = data ? "$" + data.spentUsdc.toFixed(2) : "";
  const headline = rotated
    ? `Rotated out of ${from!.name} into ${basket!.name}`
    : dust
      ? `Swept ${usd} of dust into ${basket ? basket.name : "tokenized stocks"}`
      : basket
        ? `Bought ${basket.name} for ${usd}`
        : `Bought ${usd} of tokenized stocks`;
  const legs = data?.legs ?? [];

  // A trade someone shares from the site: same layout as the link card, their stocks under the headline.
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 80px",
          background: "#0000FF",
          color: "#fff",
          fontFamily: "Inter",
        }}
      >
        <Brand />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: "Montserrat", fontWeight: 700, fontSize: 72, lineHeight: 1.06, letterSpacing: -2, maxWidth: 1040 }}>{headline}</div>
          {legs.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 30 }}>
              {legs.map((l) => (
                <div
                  key={l.symbol}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 18px 6px 6px", borderRadius: 999, background: "rgba(255,255,255,0.14)", fontSize: 24 }}
                >
                  {l.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={l.icon} width={36} height={36} style={{ borderRadius: 999, background: "white" }} alt="" />
                  ) : (
                    <div style={{ width: 36, height: 36, borderRadius: 999, background: "white", display: "flex" }} />
                  )}
                  <span>{l.symbol}</span>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>{fmtShares(l.shares)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "flex-end", flexDirection: "column", fontSize: 20, color: "rgba(255,255,255,0.7)" }}>
          <span style={{ fontSize: 26, color: "rgba(255,255,255,0.78)" }}>stockport.pro</span>
          <span style={{ marginTop: 6 }}>Not for US persons · no shareholder rights</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts },
  );
}
