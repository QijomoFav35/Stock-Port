/**
 * Themed baskets people rotate between. Every stock here had real USDC liquidity on Base when picked
 * (onchain scan of all 415 Coinbase tokenized stocks, 2026-11-25). Re-check with `npm run check-universe`.
 * Weights are basis points and must sum to 10000.
 */
export type Leg = { symbol: string; weightBps: number };
export type Basket = {
  id: string;
  name: string;
  /** One line, CT tone. */
  thesis: string;
  /** Base palette accent for cards and charts. */
  color: string;
  /** Text color on top of `color`. */
  ink: string;
  legs: Leg[];
};

/**
 * The stocks the app trades: each has a Chainlink price feed (lib/stockFeeds.ts, for min-out protection) and an
 * Aerodrome V3 USDC pool with over $90k (scan 2026-12-24). HOODc and Coinbase's iShares ETFs are left out: no price
 * feed found, so a buy can't be protected. Anything outside this list is not bought.
 */
export const UNIVERSE = [
  "NVDAc", "AAPLc", "MSFTc", "GOOGLc", "AMZNc", "METAc", "TSLAc",
  "SPCXc", "ANTc", "MSTRc", "CRCLc", "SNDKc",
  "NFLXc", "ORCLc", "PLTRc", "AMDc", "NOWc", "INTCc",
] as const;

const even = (symbols: string[]): Leg[] => {
  const base = Math.floor(10_000 / symbols.length);
  return symbols.map((symbol, i) => ({
    symbol,
    weightBps: i === symbols.length - 1 ? 10_000 - base * (symbols.length - 1) : base,
  }));
};

export const BASKETS: Basket[] = [
  {
    id: "big7",
    name: "Big 7",
    thesis: "The seven names that carry the S&P.",
    color: "#0000FF",
    ink: "#FFFFFF",
    legs: even(["AAPLc", "MSFTc", "GOOGLc", "AMZNc", "METAc", "NVDAc", "TSLAc"]),
  },
  {
    id: "ai-bubble",
    name: "AI Bubble",
    thesis: "Chips, models and the data layer.",
    color: "#3C8AFF",
    ink: "#FFFFFF",
    legs: even(["NVDAc", "ANTc", "MSFTc", "SNDKc"]),
  },
  {
    id: "ipo-szn",
    name: "IPO Szn",
    thesis: "Tokenized SpaceX and Anthropic stock.",
    color: "#0A0B0D",
    ink: "#FFFFFF",
    legs: even(["ANTc", "SPCXc"]),
  },
  {
    id: "port-elon",
    name: "Port Elon",
    thesis: "Cars, rockets, satellites.",
    color: "#FC401F",
    ink: "#FFFFFF",
    legs: [
      { symbol: "TSLAc", weightBps: 6000 },
      { symbol: "SPCXc", weightBps: 4000 },
    ],
  },
  {
    id: "crypto-bros",
    name: "Crypto Port",
    thesis: "The stocks that react when BTC moves.",
    color: "#FFD12F",
    ink: "#0A0B0D",
    legs: [
      { symbol: "MSTRc", weightBps: 6000 },
      { symbol: "CRCLc", weightBps: 4000 },
    ],
  },
  {
    id: "chip-port",
    name: "Chip Port",
    thesis: "The companies that make the chips.",
    color: "#66C800",
    ink: "#0A0B0D",
    legs: even(["NVDAc", "AMDc", "INTCc", "SNDKc"]),
  },
  {
    id: "cloud-port",
    name: "Cloud Port",
    thesis: "Software, data and streaming.",
    color: "#FEA8CD",
    ink: "#0A0B0D",
    legs: even(["ORCLc", "NOWc", "PLTRc", "NFLXc"]),
  },
];

export const DEFAULT_BASKET_ID = process.env.NEXT_PUBLIC_DEFAULT_BASKET ?? "big7";
/** Old ids still in shared links. */
const ALIASES: Record<string, string> = { mag7: "big7" };

/** Find a basket by id, following old ids (mag7 -> big7). Undefined if unknown. */
export function findBasket(id?: string | null): Basket | undefined {
  if (!id) return undefined;
  const want = ALIASES[id] ?? id;
  return BASKETS.find((x) => x.id === want);
}

export function getBasket(id?: string | null): Basket {
  const want = id ? ALIASES[id] ?? id : id;
  const b = BASKETS.find((x) => x.id === want) ?? BASKETS.find((x) => x.id === DEFAULT_BASKET_ID) ?? BASKETS[0];
  const total = b.legs.reduce((s, l) => s + l.weightBps, 0);
  if (total !== 10_000) throw new Error(`Basket ${b.id} weights sum to ${total}, not 10000`);
  return b;
}

export const BASKET_IDS = BASKETS.map((b) => b.id) as [string, ...string[]];

/** The first basket that holds a stock, for links like /baskets?basket=…&mode=sell&symbol=…. */
export function basketFor(symbol: string): Basket | undefined {
  return BASKETS.find((b) => b.legs.some((l) => l.symbol === symbol));
}
