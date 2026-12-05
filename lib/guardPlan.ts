/**
 * Server-side Loan Guard plans for agents (Bankr, "Guard my loan" from X).
 *
 * Builds the exact txs to switch on, top up or empty a wallet's Loan Guard, ready to submit as raw txs:
 * { to, data, value, chainId }, each with the Stock Port Builder Code. Nothing is signed or sent here.
 *
 * Same rules as the Guard card on /borrow:
 * - calls go only to the Aave V4 Spoke (to let Aave's Giver repay for you), to LoanGuard, or are an exact
 *   USDC approve to LoanGuard
 * - the reserve only ever repays this wallet's own debt, and withdraw only ever pays this wallet
 */
import { encodeFunctionData, erc20Abi, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";
import { withBuilderCode } from "@/lib/attribution";
import { USDC_BASE } from "@/lib/constants";
import { AAVE_SPOKE, RAY, VALUE_SCALE, spokeAbi } from "@/lib/aave";
import { GIVER, GUARD_PRESETS, LOAN_GUARD, hf, loanGuardAbi, positionManagerAbi } from "@/lib/loanGuard";
import { PlanError, type AgentTx } from "@/lib/loanPlan";
import { setWatchesCall } from "@/lib/guardWatches";

export type GuardAction = "arm" | "fund" | "withdraw" | "status";
export type GuardPlan = {
  ok: boolean;
  summary: string;
  wallet: Address;
  armed: boolean;
  reserveUsd: number;
  trigger: number | null;
  target: number | null;
  weekendTrigger: number | null;
  healthNow: number | null;
  debtUsd: number;
  transactions: AgentTx[];
};

const MIN_FUND = 1_000_000n; // $1, the contract's MIN_RESERVE
const MAX_FUND = 1_000_000_000n; // $1,000 per call keeps a typo from parking a whole wallet
const n = (x: bigint) => Math.round((Number(x) / 1e18) * 100) / 100;

export async function buildGuardPlan(p: {
  wallet: Address;
  action: GuardAction;
  /** relaxed | balanced | tight (arm only, default balanced). */
  preset?: string;
  /** Dollars of USDC to add (arm, fund) or take out (withdraw, "all" allowed). */
  usdc?: string;
}): Promise<GuardPlan> {
  if (!LOAN_GUARD) throw new PlanError("Loan Guard isn't set up on this site.");
  const { wallet, action } = p;
  const [g, giverOk, acct] = await Promise.all([
    publicClient.readContract({ address: LOAN_GUARD, abi: loanGuardAbi, functionName: "guards", args: [wallet] }),
    publicClient.readContract({ address: AAVE_SPOKE, abi: positionManagerAbi, functionName: "isPositionManager", args: [wallet, GIVER] }),
    publicClient.readContract({ address: AAVE_SPOKE, abi: spokeAbi, functionName: "getUserAccountData", args: [wallet] }),
  ]);
  const [reserve, trig, target, weekend] = g;
  const debtUsd = Number(acct[4]) / RAY / VALUE_SCALE;
  const healthNow = debtUsd > 0 ? Math.round((Number(acct[2]) / 1e18) * 100) / 100 : null;
  const armed = trig > 0n && giverOk && reserve >= MIN_FUND;
  const base = {
    wallet,
    armed,
    reserveUsd: Number(reserve) / 1e6,
    trigger: trig > 0n ? n(trig) : null,
    target: target > 0n ? n(target) : null,
    weekendTrigger: weekend > 0n ? n(weekend) : null,
    healthNow,
    debtUsd: Math.round(debtUsd * 100) / 100,
  };

  if (action === "status") {
    const summary = trig === 0n
      ? "Loan Guard is off for this wallet."
      : `Loan Guard is ${armed ? "on" : "set but not ready"}: repays from a $${base.reserveUsd.toFixed(2)} reserve when health falls under ${base.trigger}` +
        `${base.weekendTrigger ? ` (${base.weekendTrigger} while the US market is closed)` : ""}, back up to ${base.target}.` +
        `${!giverOk ? " Aave's Giver isn't allowed to repay yet." : ""}${reserve < MIN_FUND ? " The reserve is under $1, so the guard robot skips it." : ""}`;
    return { ok: true, ...base, transactions: [], summary: healthNow ? `${summary} Health now ${healthNow}.` : summary };
  }

  const txs: AgentTx[] = [];
  const push = (to: Address, data: Hex, description: string) => txs.push({ to, data: withBuilderCode(data), value: "0", chainId: 8453, description });

  if (action === "withdraw") {
    if (reserve === 0n) throw new PlanError("The Loan Guard reserve is already empty.");
    const all = !p.usdc || p.usdc.trim().toLowerCase() === "all";
    let amt = all ? reserve : parseUnits(p.usdc!.trim(), 6);
    if (amt <= 0n) throw new PlanError("Withdraw amount must be more than 0.");
    if (amt > reserve) amt = reserve;
    push(LOAN_GUARD, encodeFunctionData({ abi: loanGuardAbi, functionName: "withdraw", args: [amt] }), `Take $${formatUnits(amt, 6)} USDC out of your Loan Guard reserve`);
    return { ok: true, ...base, transactions: txs, summary: `Take $${formatUnits(amt, 6)} USDC back to this wallet. Reserve after: $${formatUnits(reserve - amt, 6)}.` };
  }

  if (p.usdc && p.usdc.trim().toLowerCase() === "all") throw new PlanError("Say a dollar amount, e.g. usdc=20. \"all\" only works for withdraw.");
  const fund = p.usdc ? parseUnits(p.usdc.trim(), 6) : 0n;
  if (action === "fund" && fund === 0n) throw new PlanError("Say how much USDC to add, e.g. usdc=20.");
  if (action === "fund" && trig === 0n) throw new PlanError("Loan Guard is off for this wallet. Switch it on first (action=arm).");
  if (fund > 0n && reserve + fund < MIN_FUND) throw new PlanError("The reserve needs at least $1 USDC.");
  if (fund > MAX_FUND) throw new PlanError("Add at most $1,000 at a time.");
  if (action === "arm" && fund === 0n && reserve === 0n) throw new PlanError("Say how much USDC the guard can use to repay, e.g. usdc=20.");

  if (fund > 0n) {
    const [bal, allowance] = await Promise.all([
      publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }),
      publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [wallet, LOAN_GUARD] }),
    ]);
    if (bal < fund) throw new PlanError(`Not enough USDC in this wallet: needs $${formatUnits(fund, 6)}, has $${formatUnits(bal, 6)}.`);
    if (action === "arm") await armCalls();
    if (allowance < fund) {
      push(USDC_BASE, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LOAN_GUARD, fund] }), `Approve exactly ${formatUnits(fund, 6)} USDC to Loan Guard`);
    }
    push(LOAN_GUARD, encodeFunctionData({ abi: loanGuardAbi, functionName: "fund", args: [fund] }), `Add $${formatUnits(fund, 6)} USDC to your Loan Guard reserve`);
  } else {
    await armCalls();
  }

  const preset = GUARD_PRESETS.find((x) => x.id === (p.preset ?? "balanced").toLowerCase()) ?? GUARD_PRESETS[1];
  const reserveAfter = formatUnits(reserve + fund, 6);
  const summary = action === "arm"
    ? `Switch on Loan Guard (${preset.name}): if health falls under ${preset.trigger} (${preset.weekend} while the US market is closed), it repays from your $${reserveAfter} reserve back up to ${preset.target}. It never sells your stock, and you can take back whatever it hasn't used.`
    : `Add $${formatUnits(fund, 6)} to your Loan Guard reserve. Reserve after: $${reserveAfter}.`;
  return { ok: true, ...base, transactions: txs, summary };

  async function armCalls() {
    const pr = GUARD_PRESETS.find((x) => x.id === (p.preset ?? "balanced").toLowerCase());
    if (!pr) throw new PlanError(`Pick a guard style: ${GUARD_PRESETS.map((x) => x.id).join(", ")}.`);
    if (debtUsd <= 0) throw new PlanError("This wallet has no Aave V4 stock loan to guard yet. Borrow first.");
    if (!giverOk) {
      push(AAVE_SPOKE, encodeFunctionData({ abi: positionManagerAbi, functionName: "setUserPositionManager", args: [GIVER, true] }), "Let Aave's Giver repay your loan from your guard reserve");
    }
    push(LOAN_GUARD!, encodeFunctionData({ abi: loanGuardAbi, functionName: "configure", args: [hf(pr.trigger), hf(pr.target), hf(pr.weekend)] }), `Set Loan Guard to ${pr.name}`);
    const watch = await setWatchesCall(wallet);
    if (watch) push(watch.to, watch.data, "Watch your stocks over the weekend and repay early if they gap down");
  }
}
