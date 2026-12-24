import type { MetadataRoute } from "next";
import { GUIDES } from "@/lib/learn";
import { UNIVERSE } from "@/lib/baskets";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";
const PAGES = ["", "/markets", "/insights", "/earn", "/borrow", "/protect", "/loop", "/dashboard", "/agent", "/communities", "/docs", "/learn", "/baskets", "/swap", "/perps", "/autopilot", "/sweep", "/stats", "/agents", "/risks", "/privacy", "/terms", "/next"];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const pages = PAGES.map((p) => ({
    url: `${SITE}${p}`,
    lastModified: now,
    changeFrequency: (p === "" || p === "/markets" ? "daily" : "weekly") as "daily" | "weekly",
    priority: p === "" ? 1 : ["/markets", "/baskets", "/borrow", "/earn", "/learn"].includes(p) ? 0.8 : 0.6,
  }));
  // Each Learn guide is its own page and the most search-friendly content on the site.
  const guides = GUIDES.map((g) => ({ url: `${SITE}/learn/${g.slug}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.7 }));
  const stocks = UNIVERSE.map((s) => ({ url: `${SITE}/stocks/${s.toLowerCase()}`, lastModified: now, changeFrequency: "daily" as const, priority: 0.8 }));
  return [...pages, ...guides, ...stocks];
}
