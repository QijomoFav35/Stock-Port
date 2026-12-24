/**
 * Basket Pulse: the honest numbers behind each basket, plus a short read.
 * - Past returns (1, 7, 30 days) from onchain Chainlink reference prices (lib/leaderboard.ts). A past return is not a yield.
 * - "Earn now": the USDC reward Aave pays for supplying the basket's stocks, weighted by the part of the basket Aave accepts.
 * - "Borrow cost": Aave's USDC borrow rate after its current borrow rewards.
 * - The read: which stocks moved it, the 7 vs 30 day trend, and a bull and a bear case we wrote for each basket.
 * Generated from data, labelled not financial advice, no price targets.
 */
import { BASKETS } from "@/lib/baskets";
import { STOCK_RESERVES } from "@/lib/aave";
import { keep } from "@/lib/fresh";
import { getLeaderboard } from "@/lib/leaderboard";
import { getAaveYield, type AaveYield } from "@/lib/aaveYield";

export type BasketPulse = {
  id: string;
  name: string;
  d1: number;
  d7: number;
  d30: number;
  /** Share of the basket with a readable price history. 0 = no numbers right now (UI shows a dash, never 0%). */
  covered: number;
  rank7: number;
  of: number;
  earnApy: number; // weighted over the whole basket
  earnShare: number; // part of the basket Aave rewards (0..1)
  earnEnds?: string;
  borrowNet?: number;
  borrowApy?: number;
  read: string[];
  bull: string;
  bear: string;
};

const VIEWS: Record<string, { bull: string; bear: string }> = {
  big7: {
    bull: "Cash-rich leaders with the biggest AI budgets. When money hides, it hides here.",
    bear: "Seven names are a big share of the whole index. When they wobble together there is nowhere to hide.",
  },
  "ai-bubble": {
    bull: "Spending on chips and data centers keeps rising, and these four sell the picks and shovels.",
    bear: "Priced for perfect growth. One soft guidance call can take 10% off in a day.",
  },
  "ipo-szn": {
    bull: "Two of the most watched private companies, one tap away instead of a waitlist.",
    bear: "Thin trading and reference prices that move in jumps. Expect big swings both ways.",
  },
  "port-elon": {
    bull: "One founder, two of the boldest bets in tech. When the story runs, it runs hard.",
    bear: "Everything rides on one person and one narrative. Concentration cuts both ways.",
  },
  "crypto-bros": {
    bull: "Moves with bitcoin, with stock market rails. A rebound in crypto lifts both.",
    bear: "Leveraged to crypto sentiment, which is in fear right now. It falls faster than BTC.",
  },
  "chip-port": {
    bull: "AI data centers need the chips and memory these four sell.",
    bear: "Chips run in cycles. When orders slow, all four can fall together.",
  },
  "cloud-port": {
    bull: "Mostly paid by subscription, so the revenue tends to repeat.",
    bear: "Priced for steady growth. A slow quarter or cheaper AI tools can hit them hard.",
  },
};

const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;

type PulseBoard = { baskets: BasketPulse[]; asOf: number; yield?: AaveYield };
export const getBasketPulse = (): Promise<PulseBoard> => keep("pulse", 5 * 60_000, 30 * 60_000, loadPulse);

async function loadPulse(): Promise<PulseBoard> {
  const [board, yld] = await Promise.all([getLeaderboard(), getAaveYield().catch(() => undefined)]);
  const by = new Map(board.stocks.map((s) => [s.symbol, s]));
  const ranked = board.baskets.filter((b) => b.covered > 0).sort((a, b) => b.d7 - a.d7);
  const baskets = BASKETS.map((bk) => {
    const row = board.baskets.find((r) => r.id === bk.id);
    const d1 = row?.d1 ?? 0;
    const d7 = row?.d7 ?? 0;
    const d30 = row?.d30 ?? 0;
    const covered = row?.covered ?? 0;
    let earnApy = 0;
    let earnShare = 0;
    const ends: string[] = [];
    for (const l of bk.legs) {
      const e = yld?.earn[l.symbol];
      if (!e) continue;
      // A reward past its end date pays nothing: drop it rather than show an expired banner.
      if (e.ends && rewardEnded(e.ends)) continue;
      earnApy += (l.weightBps / 10_000) * e.apy;
      earnShare += l.weightBps / 10_000;
      if (e.ends) ends.push(e.ends);
    }
    const legs = bk.legs.map((l) => ({ sym: l.symbol, m: by.get(l.symbol) })).filter((x) => x.m);
    const read: string[] = [];
    if (legs.length > 1) {
      const best = legs.reduce((a, b) => (b.m!.d7 > a.m!.d7 ? b : a));
      const worst = legs.reduce((a, b) => (b.m!.d7 < a.m!.d7 ? b : a));
      read.push(`${best.sym} did the most over 7 days (${pct(best.m!.d7)}). ${worst.sym} did the least (${pct(worst.m!.d7)}).`);
    }
    read.push(
      d7 >= 0 && d30 >= 0
        ? `Up over both 7 days (${pct(d7)}) and 30 days (${pct(d30)}).`
        : d7 < 0 && d30 >= 0
          ? `Pulling back this week (${pct(d7)}) but still up over 30 days (${pct(d30)}).`
          : d7 >= 0 && d30 < 0
            ? `Bouncing this week (${pct(d7)}) after a weak month (${pct(d30)}).`
            : `Down over both 7 days (${pct(d7)}) and 30 days (${pct(d30)}).`,
    );
    const rank7 = ranked.findIndex((r) => r.id === bk.id) + 1;
    if (rank7 > 0) read.push(`Number ${rank7} of ${ranked.length} baskets over 7 days.`);
    if (earnShare > 0 && yld) {
      read.push(
        `Supplied on Aave, ${Math.round(earnShare * 100)}% of this basket earns about ${pct(earnApy / earnShare, 1).slice(1)} a year in USDC, and USDC borrows cost about ${(yld.borrowNet * 100).toFixed(1)}% after Aave's rewards.`,
      );
    }
    const v = VIEWS[bk.id] ?? { bull: bk.thesis, bear: "Prices can fall, and a loan against them can be liquidated." };
    return {
      id: bk.id,
      name: bk.name,
      d1,
      d7,
      d30,
      covered,
      rank7,
      of: ranked.length,
      earnApy,
      earnShare,
      earnEnds: ends.sort()[0],
      // Only baskets with at least one stock on Aave can be borrowed against.
      borrowNet: bk.legs.some((l) => STOCK_RESERVES.some((r) => r.symbol === l.symbol)) ? yld?.borrowNet : undefined,
      borrowApy: yld?.borrowApy,
      read,
      bull: v.bull,
      bear: v.bear,
    };
  });
  return { baskets, asOf: board.asOf, yield: yld };
}

/** True once the end date has passed. A date-only value ("2026-12-10") counts through the end of that day, UTC. */
export function rewardEnded(ends: string, now = Date.now()): boolean {
  const t = Date.parse(ends);
  if (Number.isNaN(t)) return false;
  return now > (/^\d{4}-\d{2}-\d{2}$/.test(ends) ? t + 86_400_000 : t);
}
