import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/deploy-guard", "/deploy-autopilot", "/deploy-safety", "/deploy-spend", "/deploy-squads"] }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
