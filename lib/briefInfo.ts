/** What the paid brief is and returns, shared by the 402 answer, /openapi.json and the MCP offer. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro").replace(/\/$/, "");
export const BRIEF_DESCRIPTION = "Monday gap brief: pool price vs NAV for every Stock Port stock, ranked by gap risk";

const num = { type: "number" };
const str = { type: "string" };
export const BRIEF_SCHEMA = {
  type: "object",
  properties: {
    paidBy: str,
    via: str,
    at: { type: "string", format: "date-time" },
    marketClosed: { type: "boolean", description: "True outside NYSE regular hours" },
    session: { type: "string", enum: ["open", "pre-market", "after-hours", "closed"] },
    nextFlipInMin: { type: "integer", description: "Minutes to the next open, or to the close while open" },
    navFrozen: { type: "boolean", description: "Weekend and holiday window where the reference price stands still" },
    headline: str,
    stocks: {
      type: "array",
      items: { type: "object", properties: { symbol: str, pool: num, nav: num, gapPct: num, status: str, poolUsdc: num } },
    },
  },
};

/** Made-up numbers that show the shape. */
export const BRIEF_EXAMPLE = {
  paidBy: "0x0000000000000000000000000000000000000001",
  via: "x402",
  at: "2026-12-20T18:00:00.000Z",
  marketClosed: true,
  session: "closed",
  nextFlipInMin: 1230,
  navFrozen: true,
  headline: "NVDAc has the widest gap: pool above NAV by 1.2%. 1 of 12 stocks are 1% or more off NAV.",
  stocks: [{ symbol: "NVDAc", pool: 101.2, nav: 100, gapPct: 1.2, status: "watch", poolUsdc: 250000 }],
};
