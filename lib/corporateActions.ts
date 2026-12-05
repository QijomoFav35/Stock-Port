/**
 * Trading halt and corporate-action check for tokenized stocks (B20 tokens).
 *
 * B20 tokens carry a UI multiplier (shares = raw balance x multiplier). A split or a dividend adjustment changes it,
 * sometimes on a schedule, and the issuer can pause transfers. An ownerless corporate-actions registry on Base that reads
 * this state for any B20 token: current multiplier, a pending change and when it goes live, and whether transfers
 * are paused.
 *
 * Stock Port refuses a buy, a Loop or a new deposit on a stock whose transfers are paused or whose multiplier
 * changes within the next day: a split landing mid-trade would make NAV-based minimums and health math wrong.
 * Reads that fail don't block (the onchain minimums still protect the trade); they are reported as "unknown".
 */
import { getAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";

export const CORP_ACTIONS: Address = getAddress("0xC455472cd39029F8309F0D762Ee587D65A596Fe2");
/** Refuse when a multiplier change goes live within this many seconds. */
export const CORP_WINDOW_S = 86_400;

export const corpActionsAbi = [
  {
    type: "function",
    name: "status",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "decimals", type: "uint8" },
          { name: "rawSupply", type: "uint256" },
          { name: "uiMultiplier", type: "uint256" },
          { name: "newUIMultiplier", type: "uint256" },
          { name: "effectiveAt", type: "uint256" },
          { name: "pendingLive", type: "bool" },
          { name: "transferPaused", type: "bool" },
          { name: "lastRecordedMultiplier", type: "uint256" },
          { name: "historyLength", type: "uint256" },
          { name: "checkpointNeeded", type: "bool" },
        ],
      },
    ],
  },
] as const;

export type CorpActionState = "clear" | "pending" | "paused" | "unknown";
export type CorpActionStatus = {
  symbol: string;
  token: Address;
  state: CorpActionState;
  /** Current multiplier, 1.0 = no adjustment since launch. */
  multiplier?: number;
  /** Scheduled multiplier and when it goes live (unix seconds), when one is pending. */
  next?: number;
  effectiveAt?: number;
};

export async function corpActionStatuses(stocks: { symbol: string; token: Address }[], nowS = Math.floor(Date.now() / 1000)): Promise<CorpActionStatus[]> {
  const res = await Promise.allSettled(
    stocks.map((s) => publicClient.readContract({ address: CORP_ACTIONS, abi: corpActionsAbi, functionName: "status", args: [s.token] })),
  );
  return stocks.map((s, i) => {
    const r = res[i];
    if (r.status !== "fulfilled") return { ...s, state: "unknown" as const };
    const v = r.value;
    const multiplier = Number(v.uiMultiplier) / 1e18;
    const effectiveAt = Number(v.effectiveAt);
    const scheduled = v.newUIMultiplier !== v.uiMultiplier && effectiveAt > 0;
    const soon = scheduled && effectiveAt <= nowS + CORP_WINDOW_S;
    const state: CorpActionState = v.transferPaused ? "paused" : soon ? "pending" : "clear";
    return {
      ...s,
      state,
      multiplier,
      ...(scheduled ? { next: Number(v.newUIMultiplier) / 1e18, effectiveAt } : {}),
    };
  });
}

/** Plain message when any stock must not be traded or deposited right now, else undefined. */
export async function corpActionBlock(stocks: { symbol: string; token: Address }[]): Promise<string | undefined> {
  const st = await corpActionStatuses(stocks);
  const paused = st.filter((s) => s.state === "paused").map((s) => s.symbol);
  const pending = st.filter((s) => s.state === "pending").map((s) => s.symbol);
  if (paused.length) return `Trading halted by the issuer: ${paused.join(", ")}. Try again once it resumes.`;
  if (pending.length) return `Corporate action (split) within 24h for ${pending.join(", ")}. Try again after it settles.`;
  return undefined;
}
