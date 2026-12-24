import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/", "/api/mcp", "/api/brief", "/api/v1/"], disallow: ["/api/", "/deploy-guard", "/deploy-autopilot", "/deploy-spend", "/deploy-crews", "/deploy-loop", "/deploy-perps", "/deploy-stop", "/deploy-treasury", "/deploy-basket", "/deploy-basket-vault"] }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
