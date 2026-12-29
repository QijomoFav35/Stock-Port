import type { MetadataRoute } from "next";

/** Home-screen install (Android/Chrome): full-bleed square icons, so no white corners. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Stock Port",
    short_name: "Stock Port",
    description: "Your port of entry to tokenized stocks on Base.",
    start_url: "/",
    display: "standalone",
    background_color: "#15202b",
    theme_color: "#15202b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
