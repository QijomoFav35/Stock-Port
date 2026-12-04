/**
 * Farcaster Mini App: Stock Port opens inside Farcaster clients (and any host that supports the Mini App spec)
 * straight from a post. Spec: miniapps.farcaster.xyz/docs/specification.
 * Coinbase Wallet (formerly Base App) opens the normal site in its browser and needs none of this.
 */
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const MINIAPP_NAME = "Stock Port";
export const BRAND_BLUE = "#0000FF";

/** The card a post shows: 3:2 image and one launch button. `url` defaults to the page the post links to. */
export function miniAppEmbed(opts: { title?: string; image?: string; url?: string } = {}) {
  return JSON.stringify({
    version: "1",
    imageUrl: opts.image ?? `${SITE}/miniapp/embed`,
    button: {
      title: (opts.title ?? "Open Stock Port").slice(0, 32),
      action: {
        type: "launch_frame",
        name: MINIAPP_NAME,
        ...(opts.url ? { url: opts.url } : {}),
        splashImageUrl: `${SITE}/miniapp-splash.png`,
        splashBackgroundColor: BRAND_BLUE,
      },
    },
  });
}

/** Meta tags for Next metadata `other`: fc:miniapp, plus fc:frame for older clients. */
export const miniAppMeta = (opts?: Parameters<typeof miniAppEmbed>[0]) => {
  const v = miniAppEmbed(opts);
  return { "fc:miniapp": v, "fc:frame": v };
};
