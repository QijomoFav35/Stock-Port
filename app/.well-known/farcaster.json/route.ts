/**
 * GET /.well-known/farcaster.json: the Mini App manifest.
 * accountAssociation proves the domain belongs to a Farcaster account. Generate it once in the Farcaster
 * client's developer tools (Manifest tool, domain www.stockport.pro) and set the three values on the server:
 * FARCASTER_ASSOC_HEADER, FARCASTER_ASSOC_PAYLOAD, FARCASTER_ASSOC_SIGNATURE.
 */
import { NextResponse } from "next/server";
import { BRAND_BLUE, MINIAPP_NAME } from "@/lib/miniapp";

export const dynamic = "force-dynamic";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export function GET() {
  const header = process.env.FARCASTER_ASSOC_HEADER;
  const payload = process.env.FARCASTER_ASSOC_PAYLOAD;
  const signature = process.env.FARCASTER_ASSOC_SIGNATURE;
  return NextResponse.json(
    {
      ...(header && payload && signature ? { accountAssociation: { header, payload, signature } } : {}),
      miniapp: {
        version: "1",
        name: MINIAPP_NAME,
        homeUrl: SITE,
        iconUrl: `${SITE}/miniapp-icon.png`,
        splashImageUrl: `${SITE}/miniapp-splash.png`,
        splashBackgroundColor: BRAND_BLUE,
        subtitle: "Tokenized stocks on Base",
        description: "Buy a stock basket from $1, earn, borrow USDC without selling, run a Spend Agent, and join a crew. All on Base.",
        primaryCategory: "finance",
        tags: ["stocks", "base", "defi", "aave", "baskets"],
        heroImageUrl: `${SITE}/miniapp/embed`,
        tagline: "Your terminal for onchain stocks",
        ogTitle: "Stock Port",
        ogDescription: "Tokenized stocks on Base: baskets, borrow, Loan Guard, crews.",
        ogImageUrl: `${SITE}/miniapp/embed`,
        requiredChains: ["eip155:8453"],
      },
    },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}
