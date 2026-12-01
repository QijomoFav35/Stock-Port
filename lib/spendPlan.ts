/**
 * Server-side Spend Agent plans and status, for the /agent page and for agents (GET /api/agent/spend).
 *
 * status: the rules, current LTV and health, room left today, Aave's allowance, recent payments, and what
 *         happens to the loan if stocks fall 10/20/30% (spend paused, Loan Guard repays, or liquidation).
 * setup:  the txs to switch it on (allow Aave's Taker once, set the borrow allowance, write rules, add payees).
 * pay:    the one tx the agent sends: spend(user, payee, amount, memo), checked against the rules first.
 * stop:   switch the agent off.
 * Every tx carries the Stock Port Builder Code. Nothing is signed or sent here.
 */
import { encodeFunctionData, formatUnits, getAddress, isAddressEqual, parseUnits, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { withBuilderCode } from "@/lib/attribution";
import { AAVE_SPOKE, RAY, USDC_RESERVE, VALUE_SCALE, spokeAbi } from "@/lib/aave";
import { GIVER, LOAN_GUARD, hf, loanGuardAbi, positionManagerAbi } from "@/lib/loanGuard";
import { marketClosed } from "@/lib/marketClock";
import { PlanError, type AgentTx } from "@/lib/loanPlan";
import { SPEND_AGENT, SPEND_AGENT_FROM_BLOCK, TAKER, bytes32ToMemo, healthAfterDrop, memoToBytes32, spendAgentAbi, takerAbi } from "@/lib/spendAgent";

export type SpendRules = {
  on: boolean;
  agent: Address | null;
  minHealth: number;
  maxPerPayUsd: number;
  dailyCapUsd: number;
  spentTodayUsd: number;
  payees: Address[];
};
export type DropRow = { dropPct: number; health: number; spending: "allowed" | "paused"; guard: string; liquidated: boolean };
export type SpendPayment = { tx: Hex; block: number; payee: Address; amountUsd: number; healthBefore: number | null; healthAfter: number; memo: string };
export type SpendStatus = {
  ok: true;
  wallet: Address;
  deployed: boolean;
  ready: { takerActive: boolean; takerRegistered: boolean; userApproved: boolean };
  allowanceUsd: number;
  rules: SpendRules | null;
  floorNow: number;
  marketClosed: boolean;
  health: number | null;
  ltvPct: number | null;
  maxLtvPct: number | null;
  collateralUsd: number;
  debtUsd: number;
  /** USDC the agent may still spend today: smallest of daily room, Aave allowance and health room. */
  roomTodayUsd: number;
  /** USDC that could be borrowed before health reaches the floor. */
  healthRoomUsd: number;
  guardArmed: boolean;
  dropTest: DropRow[];
  payments: SpendPayment[];
  paymentsNote?: string;
  summary: string;
};
export type SpendPlan = { ok: true; summary: string; wallet: Address; transactions: AgentTx[] };

const r2 = (x: number) => Math.round(x * 100) / 100;
const usd6 = (x: bigint) => Number(x) / 1e6;
const MAX_USD = 1_000_000_000n; // $1,000 per rule value keeps a typo from opening a whole credit line

function need(): Address {
  if (!SPEND_AGENT) throw new PlanError("The Spend Agent isn't set up on this site yet.");
  return SPEND_AGENT;
}

async function readAll(wallet: Address) {
  const agent = need();
  const [acct, rules, payees, floor, ready, guard, giverOk] = await Promise.all([
    publicClient.readContract({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [wallet] }),
    publicClient.readContract({ address: agent, abi: spendAgentAbi, functionName: "rules", args: [wallet] }),
    publicClient.readContract({ address: agent, abi: spendAgentAbi, functionName: "payees", args: [wallet] }),
    publicClient.readContract({ address: agent, abi: spendAgentAbi, functionName: "minHealthNow", args: [wallet] }),
    publicClient.readContract({ address: agent, abi: spendAgentAbi, functionName: "ready", args: [wallet] }),
    LOAN_GUARD ? publicClient.readContract({ address: LOAN_GUARD, abi: loanGuardAbi, functionName: "guards", args: [wallet] }) : undefined,
    publicClient.readContract({ address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [wallet, GIVER] }),
  ]);
  return { agent, acct, rules, payees, floor, ready, guard, giverOk };
}

export async function getSpendStatus(wallet: Address): Promise<SpendStatus> {
  const { agent, acct, rules: r, payees, floor, ready, guard, giverOk } = await readAll(wallet);
  const avgCf = Number(acct[1]) / 1e18;
  const healthRaw = Number(acct[2]) / 1e18;
  const collateralUsd = Number(acct[3]) / VALUE_SCALE;
  const debtUsd = Number(acct[4]) / RAY / VALUE_SCALE;
  const hasDebt = debtUsd > 0;
  const floorNow = Number(floor) / 1e18;
  const closed = marketClosed(Date.now());

  // Borrow room before health hits the floor: weighted / (debt + x) = floor  =>  x = weighted / floor - debt.
  const weighted = collateralUsd * avgCf;
  const healthRoomUsd = Math.max(0, r2(weighted / floorNow - debtUsd));

  const [agentAddr, on, minHealth, maxPerPay, dailyCap, spentToday, day] = r;
  const today = Math.floor(Date.now() / 86_400_000);
  const spentNow = day === today ? spentToday : 0n;
  const rules: SpendRules | null =
    minHealth > 0n
      ? {
          on,
          agent: isAddressEqual(agentAddr, "0x0000000000000000000000000000000000000000") ? null : agentAddr,
          minHealth: Number(minHealth) / 1e18,
          maxPerPayUsd: usd6(maxPerPay),
          dailyCapUsd: usd6(dailyCap),
          spentTodayUsd: usd6(spentNow),
          payees: [...payees],
        }
      : null;
  const allowanceUsd = usd6(ready[3] > MAX_USD * 1000n ? MAX_USD * 1000n : ready[3]);
  const dailyRoom = rules && rules.on ? Math.max(0, rules.dailyCapUsd - rules.spentTodayUsd) : 0;
  const roomTodayUsd = r2(Math.min(dailyRoom, allowanceUsd, healthRoomUsd));

  // Loan Guard, same rule as the Safety Score: it acts when health is under the trigger that applies now.
  const reserveUsd = guard ? usd6(guard[0]) : 0;
  const guardArmed = !!guard && guard[1] > 0n && guard[0] >= 1_000_000n && giverOk;
  const trigger = guard ? Number(closed && guard[3] > 0n ? guard[3] : guard[1]) / 1e18 : 0;
  const target = guard ? Number(guard[2]) / 1e18 : 0;

  const dropTest: DropRow[] = hasDebt
    ? [10, 20, 30].map((d): DropRow => {
        const h = healthAfterDrop(healthRaw, d);
        let guardText = guard && guard[1] > 0n ? "Waits: health still above its trigger" : "Off";
        if (guardArmed && h < trigger) {
          // Collateral after the drop, weighted: h * debt. Repay x so that h*debt / (debt - x) = target.
          const w = h * debtUsd;
          const toTarget = Math.max(0, debtUsd - w / target);
          const repay = Math.min(reserveUsd, toTarget, debtUsd * 0.99);
          const after = w / (debtUsd - repay);
          guardText = `Repays $${r2(repay).toFixed(2)} from your reserve, health back to ${r2(after).toFixed(2)}`;
        } else if (guard && guard[1] > 0n && !guardArmed && h < trigger) {
          guardText = "Should act, but it isn't armed (needs Aave's Giver and at least $1 reserve)";
        }
        return { dropPct: d, health: r2(h), spending: h < floorNow ? "paused" : "allowed", guard: guardText, liquidated: h < 1 };
      })
    : [];

  let payments: SpendPayment[] = [];
  let paymentsNote: string | undefined;
  try {
    const logs = await publicClient.getContractEvents({
      address: agent,
      abi: spendAgentAbi,
      eventName: "Spent",
      args: { user: wallet },
      fromBlock: SPEND_AGENT_FROM_BLOCK,
      toBlock: "latest",
    });
    payments = logs
      .slice(-20)
      .reverse()
      .map((l) => ({
        tx: l.transactionHash,
        block: Number(l.blockNumber),
        payee: l.args.payee as Address,
        amountUsd: usd6(l.args.amount as bigint),
        // Aave reports max uint as health when there was no debt yet.
        healthBefore: (l.args.healthBefore as bigint) > 10n ** 30n ? null : r2(Number(l.args.healthBefore) / 1e18),
        healthAfter: r2(Number(l.args.healthAfter) / 1e18),
        memo: bytes32ToMemo(l.args.memo as string),
      }));
  } catch {
    paymentsNote = "Payment history is busy right now (RPC limit). Each payment is still on Basescan.";
  }

  const isReady = ready[0] && ready[1];
  const summary = !isReady
    ? "Aave hasn't switched on its Taker for this market, so the Spend Agent can't borrow yet."
    : !rules
      ? "Spend Agent is off for this wallet."
      : `Spend Agent is ${rules.on ? "on" : "paused"}. Room today: $${roomTodayUsd.toFixed(2)}. Health ${hasDebt ? r2(healthRaw).toFixed(2) : "n/a"}, floor ${floorNow.toFixed(2)}.`;

  return {
    ok: true,
    wallet,
    deployed: true,
    ready: { takerActive: ready[0], takerRegistered: ready[1], userApproved: ready[2] },
    allowanceUsd,
    rules,
    floorNow,
    marketClosed: closed,
    health: hasDebt ? r2(healthRaw) : null,
    ltvPct: collateralUsd > 0 ? r2((debtUsd / collateralUsd) * 100) : null,
    maxLtvPct: collateralUsd > 0 ? r2(avgCf * 100) : null,
    collateralUsd: r2(collateralUsd),
    debtUsd: r2(debtUsd),
    roomTodayUsd,
    healthRoomUsd,
    guardArmed,
    dropTest,
    payments,
    paymentsNote,
    summary,
  };
}

const dollars = (s: string, what: string) => {
  if (!/^\d+(\.\d{1,6})?$/.test(s.trim())) throw new PlanError(`${what} must be a dollar amount, e.g. 20.`);
  const v = parseUnits(s.trim(), 6);
  if (v <= 0n) throw new PlanError(`${what} must be more than 0.`);
  if (v > MAX_USD) throw new PlanError(`${what} can be at most $1,000.`);
  return v;
};

/** Switch on or update. Sends only what changed. Order: rules and payees first, then Aave's limit last, so an
 *  old agent can never use a fresh limit before the new rules are in place.
 *  payees: the full list wanted (removed ones are taken off). Leave undefined to keep the list as it is.
 *  allowance: only sent when given. on: keeps the current on/off state unless set. */
export async function buildSpendSetup(p: {
  wallet: Address;
  agent: Address;
  minHealth: number;
  maxPerPay: string;
  dailyCap: string;
  allowance?: string;
  payees?: Address[];
  on?: boolean;
}): Promise<SpendPlan> {
  const agentAddr = need();
  const { wallet } = p;
  if (!Number.isFinite(p.minHealth) || p.minHealth < 1.3 || p.minHealth > 10) throw new PlanError("Lowest health must be between 1.30 and 10.");
  const maxPerPay = dollars(p.maxPerPay, "Max per payment");
  const dailyCap = dollars(p.dailyCap, "Daily limit");
  const allowance = p.allowance === undefined ? undefined : dollars(p.allowance, "Total borrow limit");
  if (dailyCap < maxPerPay) throw new PlanError("The daily limit must be at least the max per payment.");
  if (allowance !== undefined && allowance < maxPerPay) throw new PlanError("The total borrow limit must be at least the max per payment.");
  const wanted = p.payees === undefined ? undefined : [...new Set(p.payees.map((a) => getAddress(a)))].filter((a) => !isAddressEqual(a, wallet));
  if (wanted?.some((a) => isAddressEqual(a, agentAddr))) throw new PlanError("The Spend Agent contract can't be a payee.");

  const [ready, existing, current, rules, guard] = await Promise.all([
    publicClient.readContract({ address: agentAddr, abi: spendAgentAbi, functionName: "ready", args: [wallet] }),
    publicClient.readContract({ address: agentAddr, abi: spendAgentAbi, functionName: "payees", args: [wallet] }),
    publicClient.readContract({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [wallet] }),
    publicClient.readContract({ address: agentAddr, abi: spendAgentAbi, functionName: "rules", args: [wallet] }),
    LOAN_GUARD ? publicClient.readContract({ address: LOAN_GUARD, abi: loanGuardAbi, functionName: "guards", args: [wallet] }) : undefined,
  ]);
  if (!ready[0] || !ready[1]) throw new PlanError("Aave hasn't switched on its Taker for this market, so the Spend Agent can't borrow yet.");
  if (Number(current[3]) <= 0) throw new PlanError("Supply stocks as collateral on /borrow first. The agent borrows against them.");
  const firstTime = rules[2] === 0n;
  if ((firstTime || !ready[2]) && allowance === undefined) throw new PlanError("Set a total borrow limit (allowance) for the first setup.");
  // Spending must stay clear of Loan Guard, or payments would end up funded from the guard reserve.
  if (guard && guard[1] > 0n) {
    const top = Number(guard[1] > guard[3] ? guard[1] : guard[3]) / 1e18;
    if (p.minHealth < top + 0.05) throw new PlanError(`Lowest health must be at least ${(top + 0.05).toFixed(2)}, just above your Loan Guard trigger (${top.toFixed(2)}).`);
  }

  const adds = wanted ? wanted.filter((a) => !existing.some((e) => isAddressEqual(e, a))) : [];
  const removes = wanted ? existing.filter((e) => !wanted.some((a) => isAddressEqual(a, e))) : [];
  if (existing.length - removes.length + adds.length > 20) throw new PlanError("At most 20 payees.");
  const on = p.on ?? (firstTime ? true : rules[1]);

  const txs: AgentTx[] = [];
  const push = (to: Address, data: Hex, description: string) => txs.push({ to, data: withBuilderCode(data), value: "0", chainId: 8453, description });
  push(
    agentAddr,
    encodeFunctionData({ abi: spendAgentAbi, functionName: "setRules", args: [p.agent, on, hf(p.minHealth), maxPerPay, dailyCap] }),
    `Your rules: ${on ? "on" : "paused"}, agent ${p.agent}, health stays at or above ${p.minHealth.toFixed(2)}, at most $${formatUnits(maxPerPay, 6)} per payment and $${formatUnits(dailyCap, 6)} per UTC day`,
  );
  for (const a of removes) push(agentAddr, encodeFunctionData({ abi: spendAgentAbi, functionName: "setPayee", args: [a, false] }), `Remove payee ${a}`);
  for (const a of adds) push(agentAddr, encodeFunctionData({ abi: spendAgentAbi, functionName: "setPayee", args: [a, true] }), `Allow payments to ${a}`);
  if (!ready[2]) {
    push(AAVE_SPOKE, encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [TAKER, true] }), "Let Aave's Taker borrow for you, only up to the limit you set");
  }
  if (allowance !== undefined && ready[3] !== allowance) {
    push(
      TAKER,
      encodeFunctionData({ abi: takerAbi, functionName: "approveBorrow", args: [AAVE_SPOKE, USDC_RESERVE.reserveId, agentAddr, allowance] }),
      `Aave limit: the Spend Agent may borrow at most $${formatUnits(allowance, 6)} USDC in total`,
    );
  }
  return {
    ok: true,
    wallet,
    transactions: txs,
    summary: `${on ? "Spend Agent on" : "Spend Agent paused"}. It may borrow USDC against your stocks only to pay you or your approved payees, at most $${formatUnits(maxPerPay, 6)} a payment and $${formatUnits(dailyCap, 6)} per UTC day${allowance !== undefined ? `, never past $${formatUnits(allowance, 6)} in total` : ""}, and never if health would fall under ${p.minHealth.toFixed(2)}. It can't sell your stocks.`,
  };
}

/** The one tx an agent sends to pay. Checked against the rules here first so it doesn't waste gas. */
export async function buildSpendPay(p: { wallet: Address; agent: Address; payee: Address; usdc: string; memo?: string }): Promise<SpendPlan> {
  const s = await getSpendStatus(p.wallet);
  const agentAddr = need();
  const amount = dollars(p.usdc, "Amount");
  const usd = usd6(amount);
  if (!s.ready.takerActive || !s.ready.takerRegistered) throw new PlanError(s.summary);
  if (!s.rules || !s.rules.on) throw new PlanError("The Spend Agent is off for this wallet. Switch it on first.");
  if (!s.rules.agent || !isAddressEqual(s.rules.agent, p.agent)) throw new PlanError("Only the agent this wallet picked can pay.");
  const payee = getAddress(p.payee);
  if (!isAddressEqual(payee, p.wallet) && !s.rules.payees.some((a) => isAddressEqual(a, payee))) throw new PlanError("That payee isn't on this wallet's list.");
  if (usd > s.rules.maxPerPayUsd) throw new PlanError(`Over the per-payment limit ($${s.rules.maxPerPayUsd}).`);
  if (usd > s.roomTodayUsd) throw new PlanError(`Only $${s.roomTodayUsd.toFixed(2)} of room left right now (daily limit, Aave limit and health floor ${s.floorNow.toFixed(2)}).`);
  const memo = memoToBytes32(p.memo ?? "");
  return {
    ok: true,
    wallet: p.wallet,
    transactions: [
      {
        to: agentAddr,
        data: withBuilderCode(encodeFunctionData({ abi: spendAgentAbi, functionName: "spend", args: [p.wallet, payee, amount, memo] })),
        value: "0",
        chainId: 8453,
        description: `Borrow $${formatUnits(amount, 6)} USDC against your stocks and pay ${payee}`,
      },
    ],
    summary: `Pay $${formatUnits(amount, 6)} to ${payee} with a USDC loan against your stocks. Nothing is sold. Health stays at or above ${s.floorNow.toFixed(2)} or the payment is refused.`,
  };
}

/** Switch off, set Aave's limit to $0, and (optionally) take back Aave's Taker permission entirely. */
export async function buildSpendStop(wallet: Address, revokeTaker = false): Promise<SpendPlan> {
  const agentAddr = need();
  const txs: AgentTx[] = [{ to: agentAddr, data: withBuilderCode(encodeFunctionData({ abi: spendAgentAbi, functionName: "stop" })), value: "0", chainId: 8453, description: "Stop the Spend Agent" }];
  const [allowance, takerOn] = await Promise.all([
    publicClient.readContract({ address: TAKER, abi: takerAbi, functionName: "borrowAllowance", args: [AAVE_SPOKE, USDC_RESERVE.reserveId, wallet, agentAddr] }),
    publicClient.readContract({ address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [wallet, TAKER] }),
  ]);
  if (allowance > 0n) {
    txs.push({
      to: TAKER,
      data: withBuilderCode(encodeFunctionData({ abi: takerAbi, functionName: "approveBorrow", args: [AAVE_SPOKE, USDC_RESERVE.reserveId, agentAddr, 0n] })),
      value: "0",
      chainId: 8453,
      description: "Set the Aave borrow limit for the Spend Agent to $0",
    });
  }
  if (revokeTaker && takerOn) {
    txs.push({
      to: AAVE_SPOKE,
      data: withBuilderCode(encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [TAKER, false] })),
      value: "0",
      chainId: 8453,
      description: "Take back Aave's Taker permission on your account",
    });
  }
  return { ok: true, wallet, transactions: txs, summary: `Stop the Spend Agent and set its Aave borrow limit to $0${revokeTaker ? ", and take back Aave's Taker permission" : ""}.` };
}
