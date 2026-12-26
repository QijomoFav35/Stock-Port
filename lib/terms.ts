/**
 * The words of the stock and crypto market, in one place. Every card, share post and bull or bear case uses these and no
 * homemade ones. The models get GLOSSARY in their prompt, inTerms puts right what they still say in plain words (before
 * the fact check, so the final wording is what gets checked), and lib/marketRead.ts runs every card through it once more.
 * scripts/check-insights.mjs fails when a card written in code uses a word from SWAPS.
 * To add a term: one line in SWAPS. Only swap words that mean exactly the same.
 */
const SWAPS: [RegExp, string][] = [
  [/\b(?:large|larger|big|bigger|major) (?:traders|buyers and sellers|wallets|holders|players)\b/gi, "whales"],
  [/\b(?:large|larger|big|bigger) buyers\b/gi, "whale buyers"],
  [/\b(?:large|larger|big|bigger) sellers\b/gi, "whale sellers"],
  [/\b(?:large|larger|big|bigger) trades\b/gi, "whale trades"],
  [/\b(?:small|smaller|little) (?:traders|investors|wallets|holders|players|ones)\b/gi, "retail"],
  [/\b(?:small|smaller) trades\b/gi, "retail trades"],
  [/\bmoney flows?\b/gi, "order flow"],
  [/\bbuying and selling\b/gi, "trading"],
  [/\bmoney (?:coming|flowing|moving|going) in(?:to)?\b/gi, "inflows into"],
  [/\bmoney (?:coming|flowing|moving|going) out of\b/gi, "outflows from"],
  [/\bprice (?:swings|jumps and drops)\b/gi, "volatility"],
  [/\b(?:highest price|record high|highest level) ever\b/gi, "all-time high"],
  [/\bchip makers\b/gi, "semis"],
  [/\bbets? that (?:the )?(?:stock|price|shares) will fall\b/gi, "shorts"],
];

/** The same text in market terms. A capital at the start stays a capital. */
export const inTerms = (s: string) => SWAPS.reduce((t, [from, to]) => t.replace(from, (m) => (/^[A-Z]/.test(m) ? to[0].toUpperCase() + to.slice(1) : to)), s);
/** The first plain phrase that has a market term, for the checks. */
export const offTerm = (s: string) => SWAPS.map(([from]) => s.match(from)?.[0]).find(Boolean);

export const GLOSSARY = `Use the words traders use on stock and crypto desks, never homemade ones:
- who: whales (trades of $100K or more on Base), retail, bulls, bears, longs, shorts, holders
- flows: net inflow, net outflow, accumulation, distribution, buy-side, sell-side, order flow, volume, rotation, profit-taking, positioning
- price: rally, sell-off, pullback, breakout, gap up, gap down, premium, discount, all-time high, volatility, momentum, support, resistance
- drivers: catalyst, tailwind, headwind, guidance, earnings beat, earnings miss, margins, risk-on, risk-off, rate cut, rate hike, sentiment, exposure
Use a term only when the evidence supports it. Keep sentences short, so someone new can follow them.`;
