/**
 * Squad board, read straight from the chain (no database):
 * - every squad and its members from Squads,
 * - "holding": the member's wallet holds at least $1 of their squad's basket stocks, or has Loan Guard on,
 * - "shielded": Loan Guard is on (a trigger is set and at least $1 sits in the reserve).
 * Squads rank by shielded members, then holders, then members. Volume plays no part, so wash trading can't move it.
 * Cached 2 min per server process.
 */
import { getAddress, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { SQUADS, squadPortsAbi } from "@/lib/squads";
import { LOAN_GUARD, loanGuardAbi } from "@/lib/loanGuard";
import { BASKETS, getBasket } from "@/lib/baskets";
import { listTokenizedStocks } from "@/lib/tokenizedStocks";

export type SquadRow = {
  id: Hex;
  slug: string;
  basket: string;
  basketName: string;
  creator: Address;
  members: number;
  holders: number;
  shielded: number;
  createdAt: number;
};
export type SquadBoard = { squads: SquadRow[]; asOf: number; live: boolean };

const MAX_SQUADS = 200;
const MAX_MEMBERS = 300;
const TTL = 120_000;
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const;

let cache: { at: number; value: SquadBoard } | undefined;
let inflight: Promise<SquadBoard> | undefined;

async function compute(): Promise<SquadBoard> {
  if (!SQUADS) return { squads: [], asOf: Date.now(), live: false };
  const count = Number(await publicClient.readContract({ address: SQUADS, abi: squadPortsAbi, functionName: "squadCount" }));
  const n = Math.min(count, MAX_SQUADS);
  if (!n) return { squads: [], asOf: Date.now(), live: true };
  const at = await publicClient.multicall({
    contracts: Array.from({ length: n }, (_, i) => ({ address: SQUADS!, abi: squadPortsAbi, functionName: "squadAt" as const, args: [BigInt(count - 1 - i)] as const })),
    allowFailure: true,
  });
  const squads = at.flatMap((r) => (r.status === "success" ? [r.result] : []));
  const lists = await publicClient.multicall({
    contracts: squads.map((c) => ({ address: SQUADS!, abi: squadPortsAbi, functionName: "membersOf" as const, args: [c[0], 0n, BigInt(MAX_MEMBERS)] as const })),
    allowFailure: true,
  });
  const members = lists.map((r) => (r.status === "success" ? (r.result as readonly Address[]) : []));

  // Loan Guard state for every member.
  const everyone = [...new Set(members.flat().map((a) => getAddress(a)))];
  const shielded = new Set<Address>();
  if (LOAN_GUARD && everyone.length) {
    const g = await publicClient.multicall({
      contracts: everyone.map((u) => ({ address: LOAN_GUARD!, abi: loanGuardAbi, functionName: "guards" as const, args: [u] as const })),
      allowFailure: true,
    });
    g.forEach((r, i) => {
      if (r.status === "success" && r.result[1] > 0n && r.result[0] >= 1_000_000n) shielded.add(everyone[i]);
    });
  }

  // Basket stock balances, valued at the reference price.
  const tokens = await listTokenizedStocks().catch(() => []);
  const bySym = new Map(tokens.map((t) => [t.symbol, t]));
  const checks: { squad: number; user: Address; sym: string }[] = [];
  squads.forEach((c, ci) => {
    const legs = getBasket(c[2]).legs;
    for (const u of members[ci]) for (const l of legs) if (bySym.get(l.symbol)) checks.push({ squad: ci, user: getAddress(u), sym: l.symbol });
  });
  const bal = checks.length
    ? await publicClient.multicall({
        contracts: checks.map((k) => ({ address: getAddress(bySym.get(k.sym)!.contract_address), abi: erc20, functionName: "balanceOf" as const, args: [k.user] as const })),
        allowFailure: true,
      })
    : [];
  const held = squads.map(() => new Map<Address, number>());
  checks.forEach((k, i) => {
    const r = bal[i];
    const t = bySym.get(k.sym)!;
    if (r?.status !== "success" || !t.nav_price) return;
    const usd = (Number(r.result) / 10 ** t.decimals) * t.nav_price;
    held[k.squad].set(k.user, (held[k.squad].get(k.user) ?? 0) + usd);
  });

  const rows: SquadRow[] = squads.map((c, ci) => {
    const list = members[ci].map((a) => getAddress(a));
    const holders = list.filter((u) => shielded.has(u) || (held[ci].get(u) ?? 0) >= 1).length;
    const b = getBasket(c[2]);
    return {
      id: c[0],
      slug: c[1],
      basket: b.id,
      basketName: b.name,
      creator: getAddress(c[3]),
      members: Number(c[4]),
      holders,
      shielded: list.filter((u) => shielded.has(u)).length,
      createdAt: Number(c[5]),
    };
  });
  rows.sort((a, b) => b.shielded - a.shielded || b.holders - a.holders || b.members - a.members || a.createdAt - b.createdAt);
  return { squads: rows, asOf: Date.now(), live: true };
}

export async function getSquadBoard(): Promise<SquadBoard> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  inflight ??= compute()
    .then((value) => {
      cache = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inflight = undefined;
    });
  return inflight;
}

export const BASKET_CHOICES = BASKETS.map((b) => ({ id: b.id, name: b.name }));
