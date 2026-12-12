/**
 * Fewer wallet prompts for wallets that can't bundle calls (no EIP-5792 atomic batch, e.g. Rabby, Rainbow).
 *
 * Turns a checked list of one-by-one calls into the shortest list that does the same thing:
 *  - an exact approval to the swap router becomes a gasless EIP-2612 permit signature, sent inside the router's
 *    own multicall as selfPermitIfNecessary, right before the swap (if someone submits the signature first,
 *    the allowance is already set and the swap still goes through)
 *  - an exact approval to the lending pool becomes a permit signature, sent inside the pool's own multicall as
 *    permitReserve, together with every following pool call (supply, collateral on, borrow, repay, withdraw)
 *
 * Every signature names one token, one spender (the router or the pool, nothing else), the exact amount and a
 * 30-minute deadline. If a token doesn't take permits, its approval stays a normal transaction.
 * Then every call is simulated against Base in order before the first prompt.
 */
import {
  createPublicClient,
  decodeFunctionData,
  domainSeparator,
  encodeFunctionData,
  erc20Abi,
  http,
  isAddressEqual,
  parseSignature,
  toFunctionSelector,
  type Address,
  type Hex,
  type TypedDataDomain,
  type WalletClient,
} from "viem";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { AAVE_SPOKE, STOCK_RESERVES, USDC_RESERVE } from "@/lib/aave";
import { AERODROME_ROUTER, routerMulticallAbi } from "@/lib/aerodrome";
import { USDC_BASE } from "@/lib/constants";
import { isUserRejection } from "@/lib/walletCaps";
import { LOAN_GUARD, loanGuardAbi } from "@/lib/loanGuard";
import { isTokenizedStock } from "@/lib/txGuard";
import { toBasketSell } from "@/lib/basketSell";

export type PlanCall = { to: Address; data: Hex; label: string; checked?: true; value?: Hex };

const permitAbi = [
  { type: "function", name: "nonces", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "DOMAIN_SEPARATOR", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
] as const;

const spokeMulticallAbi = [
  { type: "function", name: "multicall", stateMutability: "nonpayable", inputs: [{ type: "bytes[]", name: "data" }], outputs: [{ type: "bytes[]" }] },
  {
    type: "function",
    name: "permitReserve",
    stateMutability: "nonpayable",
    inputs: [
      { type: "uint256", name: "reserveId" },
      { type: "address", name: "onBehalfOf" },
      { type: "uint256", name: "value" },
      { type: "uint256", name: "deadline" },
      { type: "uint8", name: "permitV" },
      { type: "bytes32", name: "permitR" },
      { type: "bytes32", name: "permitS" },
    ],
    outputs: [],
  },
] as const;

const selfPermitAbi = [
  {
    type: "function",
    name: "selfPermitIfNecessary",
    stateMutability: "payable",
    inputs: [
      { type: "address", name: "token" },
      { type: "uint256", name: "value" },
      { type: "uint256", name: "deadline" },
      { type: "uint8", name: "v" },
      { type: "bytes32", name: "r" },
      { type: "bytes32", name: "s" },
    ],
    outputs: [],
  },
] as const;

const PERMIT_TYPES = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** Simulation goes straight to the public Base node: it runs Base's built-in stock tokens, wallet simulators can't yet. */
const simClient = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });

const reserveIdOf = (token: Address) =>
  isAddressEqual(token, USDC_BASE) ? USDC_RESERVE.reserveId : STOCK_RESERVES.find((r) => isAddressEqual(r.token, token))?.reserveId;

/** The token's EIP-712 domain, checked against its own DOMAIN_SEPARATOR. undefined = no permit support. */
async function permitDomain(token: Address): Promise<TypedDataDomain | undefined> {
  try {
    const [sep, name] = await Promise.all([
      publicClient.readContract({ address: token, abi: permitAbi, functionName: "DOMAIN_SEPARATOR" }),
      publicClient.readContract({ address: token, abi: permitAbi, functionName: "name" }),
    ]);
    const candidates: TypedDataDomain[] = [];
    try {
      const d = await publicClient.getEip712Domain({ address: token });
      candidates.push({ name: d.domain.name, version: d.domain.version, chainId: base.id, verifyingContract: token });
    } catch {
      /* token without EIP-5267: try the usual versions */
    }
    for (const version of ["2", "1"]) candidates.push({ name, version, chainId: base.id, verifyingContract: token });
    return candidates.find((d) => domainSeparator({ domain: d }).toLowerCase() === sep.toLowerCase());
  } catch {
    return undefined;
  }
}

/** Two permits for the same token in one plan need consecutive nonces: `used` counts the ones already signed. */
export async function signPermit(wc: WalletClient, account: Address, token: Address, spender: Address, value: bigint, deadline: bigint, used: Map<string, bigint>) {
  const domain = await permitDomain(token);
  if (!domain) return undefined;
  const key = token.toLowerCase();
  const onchain = await publicClient.readContract({ address: token, abi: permitAbi, functionName: "nonces", args: [account] });
  const nonce = onchain + (used.get(key) ?? 0n);
  used.set(key, (used.get(key) ?? 0n) + 1n);
  const sig = await wc.signTypedData({
    account,
    domain,
    types: PERMIT_TYPES,
    primaryType: "Permit",
    message: { owner: account, spender, value, nonce, deadline },
  });
  const { r, s, v, yParity } = parseSignature(sig);
  return { v: Number(v ?? BigInt(27 + (yParity ?? 0))), r, s };
}

const ROUTER_MULTICALL = toFunctionSelector(routerMulticallAbi[0]).toLowerCase();

/**
 * The shortest one-by-one plan for `calls` (already checked). Asks for permit signatures as it goes, so every
 * signature comes before the first transaction. `onSign` reports which signature is open.
 * A rejected signature throws (nothing was sent). A wallet that can't sign typed data gets the original calls.
 */
export async function compressCalls(
  wc: WalletClient,
  account: Address,
  calls: PlanCall[],
  onSign?: (text: string) => void,
): Promise<PlanCall[]> {
  // Multi-stock sells on Aerodrome: one Permit2 signature for every stock instead of one permit each.
  try {
    calls = await toBasketSell(wc, account, calls, onSign);
  } catch (e) {
    if (isUserRejection(e)) throw e;
  }
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const used = new Map<string, bigint>();
  const out: PlanCall[] = [];
  let spoke: { data: Hex[]; labels: string[] } = { data: [], labels: [] };
  let routerPermits: Hex[] = [];
  const flush = () => {
    if (!spoke.data.length) return;
    out.push(
      spoke.data.length === 1
        ? { to: AAVE_SPOKE, data: spoke.data[0], label: spoke.labels[0], checked: true }
        : {
            to: AAVE_SPOKE,
            data: encodeFunctionData({ abi: spokeMulticallAbi, functionName: "multicall", args: [spoke.data] }),
            label: poolLabel(spoke.labels),
            checked: true,
          },
    );
    spoke = { data: [], labels: [] };
  };
  const nSigs = calls.filter((c) => approvalTo(c, AAVE_SPOKE) || approvalTo(c, AERODROME_ROUTER)).length;
  let signed = 0;

  try {
    for (const c of calls) {
      const toSpoke = approvalTo(c, AAVE_SPOKE);
      const toRouter = approvalTo(c, AERODROME_ROUTER);
      if (toSpoke || toRouter) {
        const a = (toSpoke ?? toRouter)!;
        const rid = reserveIdOf(c.to);
        signed += 1;
        onSign?.(nSigs > 1 ? `Sign in wallet · ${signed} of ${nSigs} · No gas` : "Sign in wallet · No gas");
        const sig = toSpoke && rid === undefined ? undefined : await signPermit(wc, account, c.to, a.spender, a.amount, deadline, used);
        if (!sig) {
          // No permit on this token: keep the approval as its own transaction.
          flush();
          out.push(c);
          continue;
        }
        if (toSpoke) {
          spoke.data.push(
            encodeFunctionData({ abi: spokeMulticallAbi, functionName: "permitReserve", args: [rid!, account, a.amount, deadline, sig.v, sig.r, sig.s] }),
          );
          spoke.labels.push(c.label);
        } else {
          routerPermits.push(encodeFunctionData({ abi: selfPermitAbi, functionName: "selfPermitIfNecessary", args: [c.to, a.amount, deadline, sig.v, sig.r, sig.s] }));
        }
        continue;
      }
      if (isAddressEqual(c.to, AAVE_SPOKE)) {
        spoke.data.push(c.data);
        spoke.labels.push(c.label);
        continue;
      }
      flush();
      if (isAddressEqual(c.to, AERODROME_ROUTER) && routerPermits.length && BigInt(c.value ?? "0x0") === 0n) {
        const inner: readonly Hex[] =
          c.data.slice(0, 10).toLowerCase() === ROUTER_MULTICALL ? decodeFunctionData({ abi: routerMulticallAbi, data: c.data }).args[0] : [c.data];
        out.push({
          to: AERODROME_ROUTER,
          data: encodeFunctionData({ abi: routerMulticallAbi, functionName: "multicall", args: [[...routerPermits, ...inner]] }),
          label: c.label,
          checked: true,
          value: c.value,
        });
        routerPermits = [];
        continue;
      }
      // Loan Guard: "set your guard" + "watch your stocks" are one configureFull on v2.
      const prev = out[out.length - 1];
      if (LOAN_GUARD && prev && isAddressEqual(c.to, LOAN_GUARD) && isAddressEqual(prev.to, LOAN_GUARD)) {
        const merged = mergeGuard(prev.data, c.data);
        if (merged) {
          out[out.length - 1] = { to: LOAN_GUARD, data: merged, label: prev.label, checked: true };
          continue;
        }
      }
      out.push(c);
    }
    flush();
    if (routerPermits.length) return calls; // a permit with no swap after it: should never happen, keep the plain plan
    return out;
  } catch (e) {
    if (isUserRejection(e)) throw e;
    return calls; // wallet can't sign typed data: plain approvals
  }
}

function mergeGuard(a: Hex, b: Hex): Hex | undefined {
  try {
    const x = decodeFunctionData({ abi: loanGuardAbi, data: a });
    const y = decodeFunctionData({ abi: loanGuardAbi, data: b });
    if (x.functionName !== "configure" || y.functionName !== "setWatches") return undefined;
    const [trigger, target, weekend] = x.args as readonly [bigint, bigint, bigint];
    const [list, drift] = y.args as readonly [readonly { pool: Address; feed: Address }[], bigint];
    return encodeFunctionData({ abi: loanGuardAbi, functionName: "configureFull", args: [trigger, target, weekend, list, drift] });
  } catch {
    return undefined;
  }
}

/**
 * For wallets that confirm one by one: the shortest plan (see compressCalls), simulated on Base before any prompt.
 * Throws with a plain message if the simulation says a step would fail (nothing sent).
 * `simulated` is false when the node couldn't simulate (the plan still goes ahead).
 */
export async function prepareSequential<T extends PlanCall>(
  wc: WalletClient,
  account: Address,
  calls: T[],
  onStep?: (text: string) => void,
): Promise<{ plan: PlanCall[]; simulated: boolean }> {
  const plan = await compressCalls(wc, account, calls, onStep);
  onStep?.("Checking…");
  const bad = await simulatePlan(account, plan);
  if (bad) throw new Error(`Simulation says "${bad}" would fail, so nothing was sent. Refresh and try again.`);
  return { plan, simulated: bad === null };
}

/** The wallet line for step i of a one-by-one plan. */
export const stepText = (_c: PlanCall, i: number, n: number, _simulated: boolean) =>
  n > 1 ? `Confirm in wallet · ${i + 1} of ${n}` : "Confirm in wallet";

/** "Deposit NVDAc, collateral on, borrow USDC" from the pool calls' own labels. */
function poolLabel(labels: string[]) {
  const parts = labels
    .filter((l) => !l.startsWith("Approve"))
    .map((l, i) => {
      const t = /^Use .+ as collateral$/.test(l) ? "collateral on" : l;
      return i === 0 ? t.charAt(0).toUpperCase() + t.slice(1) : t.charAt(0).toLowerCase() + t.slice(1);
    });
  return parts.join(", ") || labels.join(", ");
}

function approvalTo(c: PlanCall, spender: Address) {
  // Every tokenized stock (not only the 8 Aave reserves): ANTc, MSTRc, CRCLc, SNDKc get permits too.
  const isToken = isAddressEqual(c.to, USDC_BASE) || isTokenizedStock(c.to);
  if (!isToken) return undefined;
  try {
    const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
    if (d.functionName !== "approve") return undefined;
    const [s, amount] = d.args as readonly [Address, bigint];
    return isAddressEqual(s, spender) ? { spender, amount } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs the whole plan against Base, in order, before any prompt.
 * Returns the label of the first call that would fail, null if all pass, undefined if the node couldn't simulate.
 */
export async function simulatePlan(account: Address, calls: PlanCall[]): Promise<string | null | undefined> {
  try {
    const { results } = await simClient.simulateCalls({ account, calls: calls.map((c) => ({ to: c.to, data: c.data, value: BigInt(c.value ?? "0x0") })) });
    const bad = results.findIndex((r) => r.status !== "success");
    return bad === -1 ? null : calls[bad].label;
  } catch {
    return undefined;
  }
}
