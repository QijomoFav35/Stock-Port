import type { NextConfig } from "next";
import { PHASE_PRODUCTION_SERVER } from "next/constants";
import { fixNextRouter } from "./scripts/fix-next-router";

/**
 * Base Account (@base-org/account) depends on @coinbase/cdp-sdk, which imports the optional
 * x402 payment packages. We never use x402, so point those imports at a stub module
 * (lib/stubs/empty.js) instead of failing the build with "Module not found".
 */
const optionalX402 = [
  "@x402/core",
  "@x402/core/client",
  "@x402/core/schemas",
  "@x402/core/server",
  "@x402/evm",
  "@x402/evm/auth-capture/client",
  "@x402/evm/batch-settlement/client",
  "@x402/evm/exact/client",
  "@x402/evm/exact/server",
  "@x402/evm/exact/v1/client",
  "@x402/evm/upto/client",
  "@x402/evm/upto/server",
  "@x402/svm",
  "@x402/svm/exact/client",
  "@x402/svm/exact/server",
  "@x402/svm/exact/v1/client",
  "@x402/svm/upto/client",
  "@x402/svm/upto/server",
  "@x402/extensions",
  "@x402/extensions/bazaar",
  "@x402/extensions/builder-code",
  "@x402/express",
  "@x402/fetch",
];
const STUB = "./lib/stubs/empty.js";

const isProd = process.env.NODE_ENV === "production";

/** Script hosts for optional analytics (only added when that analytics is switched on). */
const analyticsHosts = [
  process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID ? new URL(process.env.NEXT_PUBLIC_UMAMI_SRC || "https://cloud.umami.is/script.js").origin : "",
  process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ? "https://plausible.io" : "",
].filter(Boolean);

/**
 * Content Security Policy. Scripts only from this site (plus optional analytics). Next.js needs inline scripts
 * without nonces, and the dev server needs eval. Wallets talk to many RPC and relay hosts, so connect-src allows
 * any https/wss endpoint; Base Account opens keys.coinbase.com as a popup (not covered by CSP) and may embed it.
 * Nothing may frame this site, plugins are off, and forms and <base> stay on this origin.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"} ${analyticsHosts.join(" ")}`.trim(),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.reown.com",
  `connect-src 'self' https: wss:${isProd ? "" : " ws: http://localhost:*"}`,
  // WalletConnect (Reown) checks the site in an iframe; Privy runs its sign-in and embedded wallet in an iframe.
  "frame-src 'self' https://keys.coinbase.com https://*.coinbase.com https://verify.walletconnect.com https://verify.walletconnect.org https://secure.walletconnect.org https://auth.privy.io https://*.privy.io",
  "worker-src 'self' blob:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

/** Basic hardening for every response. */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Pages you just visited open instantly when you come back to them (live data pages for 30s, fixed pages for 3 min).
  experimental: { staleTimes: { dynamic: 30, static: 180 } },
  // Addresses people try first.
  async redirects() {
    return [
      { source: "/about", destination: "/docs#what", permanent: false },
      { source: "/fees", destination: "/docs#fees", permanent: false },
      { source: "/security", destination: "/risks", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Stock logos never change: browsers keep them for a week.
      { source: "/stock-icons/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }] },
    ];
  },
  turbopack: {
    resolveAlias: Object.fromEntries(optionalX402.map((m) => [m, STUB])),
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      ...Object.fromEntries(optionalX402.map((m) => [m, false])),
    };
    return config;
  },
};

export default function config(phase: string): NextConfig {
  if (phase !== PHASE_PRODUCTION_SERVER) fixNextRouter();
  return nextConfig;
}
