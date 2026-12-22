/**
 * What AI agents can pay for, one list for everything that names it: the routes (lib/paidRoute.ts), /openapi.json,
 * /AGENTS.md, /llms.txt, the skill, the MCP server and the AI Agents page. Add a service here and a route for it.
 * Plain data, no server imports.
 */
import { BRIEF_DESCRIPTION, BRIEF_EXAMPLE, BRIEF_SCHEMA } from "@/lib/briefInfo";

export type ServiceId = "brief" | "why" | "flow" | "risk" | "pattern";
export type Service = {
  id: ServiceId;
  /** First 3 letters go in the one-time payment memo, so they must differ between services. */
  tag: string;
  path: string;
  name: string;
  description: string;
  /** Dollars. The brief's price can be changed with PAYWALL_PRICE_USDC. */
  usd: string;
  params: Record<string, { type: string; description: string; required?: boolean }>;
  /** A call that works as it is. */
  input: Record<string, string>;
  schema: object;
  example: object;
};

const num = { type: "number" };
const str = { type: "string" };
const obj = (properties: Record<string, object>) => ({ type: "object", properties });
const arr = (properties: Record<string, object>) => ({ type: "array", items: obj(properties) });
const STOCK = { type: "string", description: "A stock on Stock Port, e.g. NVDAc or NVDA" };

export const SERVICES: Service[] = [
  {
    id: "why",
    tag: "why",
    path: "/api/v1/why",
    name: "Why stocks are moving",
    description: "The cause behind today's market and its biggest movers, in plain words, with the articles and SEC filings it comes from",
    usd: "0.05",
    params: { stock: { ...STOCK, description: `${STOCK.description}. Leave out for the market and its biggest movers` } },
    input: {},
    schema: obj({ at: str, stories: arr({ topic: str, move: str, headline: str, why: str, sources: { type: "array", items: obj({ label: str, url: str }) } }) }),
    example: { at: "2026-12-22T18:00:00.000Z", stories: [{ topic: "SNDK", move: "SNDK -6.5% today", headline: "Chip export bill hits memory makers", why: "Congress passed limits on AI hardware exports, and memory stocks fell with the chip sector.", sources: [{ label: "example.com", url: "https://example.com/article" }] }] },
  },
  {
    id: "flow",
    tag: "flo",
    path: "/api/v1/flow",
    name: "Money flow on Base",
    description: "Net dollars bought or sold of each tokenized stock in its main Base pool over 24 and 4 hours, with trades of $10K or more counted apart",
    usd: "0.02",
    params: { stock: { ...STOCK, description: `${STOCK.description}. Leave out for every stock` } },
    input: {},
    schema: obj({ at: str, stocks: arr({ symbol: str, netUsd24h: num, buyUsd24h: num, sellUsd24h: num, netUsd4h: num, largeNetUsd24h: num, largeBuys: num, largeSells: num, trades24h: num }) }),
    example: { at: "2026-12-22T18:00:00.000Z", stocks: [{ symbol: "NVDAc", netUsd24h: -1400000, buyUsd24h: 11300000, sellUsd24h: 12700000, netUsd4h: -90000, largeNetUsd24h: 303000, largeBuys: 106, largeSells: 84, trades24h: 16963 }] },
  },
  {
    id: "risk",
    tag: "ris",
    path: "/api/v1/loan-risk",
    name: "Stock loans close to liquidation",
    description: "Every open loan against tokenized stocks on Aave V4 on Base: health, debt, collateral, and how far the stocks can fall before liquidation. Wallets are masked",
    usd: "0.02",
    params: { within: { type: "number", description: "Only loans liquidated by a fall of this many percent or less, 1 to 100 (default 100: all)" } },
    input: { within: "20" },
    schema: obj({ at: str, openLoans: num, returned: num, debtUsd: num, loans: arr({ wallet: str, health: num, fallToLiquidationPct: num, debtUsd: num, collateral: { type: "array", items: str }, guarded: { type: "boolean" } }) }),
    example: { at: "2026-12-22T18:00:00.000Z", openLoans: 289, returned: 1, debtUsd: 2500, loans: [{ wallet: "0x1234…abcd", health: 1.05, fallToLiquidationPct: 4.8, debtUsd: 2500, collateral: ["NVDAc"], guarded: false }] },
  },
  {
    id: "pattern",
    tag: "pat",
    path: "/api/v1/pattern",
    name: "How a stock usually trades",
    description: "One stock's past sessions counted from onchain closing prices: every weekday, and the day after a move of 3% or more, with sample sizes and the middle half of outcomes. Past counts, not a forecast",
    usd: "0.02",
    params: { stock: { ...STOCK, required: true } },
    input: { stock: "NVDAc" },
    schema: obj({ at: str, symbol: str, lastClose: num, sessions: num, patterns: arr({ when: str, sessions: num, closedHigher: num, anyDayHigherPct: num, medianPct: num, middleHalfPct: { type: "array", items: num } }), closes: arr({ date: str, price: num }) }),
    example: { at: "2026-12-22T18:00:00.000Z", symbol: "NVDAc", lastClose: 180.1, sessions: 84, patterns: [{ when: "Tuesday", sessions: 17, closedHigher: 9, anyDayHigherPct: 52, medianPct: 0.2, middleHalfPct: [-1.1, 1.4] }], closes: [{ date: "2026-12-21", price: 180.1 }] },
  },
  {
    id: "brief",
    tag: "gap",
    path: "/api/brief",
    name: "Gap brief",
    description: BRIEF_DESCRIPTION,
    usd: process.env.PAYWALL_PRICE_USDC || "0.05",
    params: { stock: { ...STOCK, description: `${STOCK.description}. Leave out for every stock` } },
    input: {},
    schema: BRIEF_SCHEMA,
    example: BRIEF_EXAMPLE,
  },
];
export const service = (id: ServiceId) => SERVICES.find((s) => s.id === id)!;
export const usdPrice = (s: Service) => `$${Number(s.usd).toFixed(2)}`;
export const exampleUrl = (site: string, s: Service) => `${site}${s.path}${Object.keys(s.input).length ? `?${new URLSearchParams(s.input)}` : ""}`;
