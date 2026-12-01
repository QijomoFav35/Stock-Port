import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const PAGES = ["", "/markets", "/borrow", "/loan", "/agent", "/crews", "/docs", "/brand-kit", "/baskets", "/stats", "/privacy"];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return PAGES.map((p) => ({ url: `${SITE}${p}`, lastModified: now, changeFrequency: p === "" ? "daily" : "weekly", priority: p === "" ? 1 : 0.7 }));
}
