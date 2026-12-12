/**
 * One signature for multi-stock sells on wallets that can't batch calls (no EIP-5792).
 *
 * Takes an already-checked plan (lib/txGuard.ts) that holds an Aerodrome router multicall of 2+ stock -> USDC
 * sells plus exact approvals of those stocks to the router, and turns it into:
 *   - approve(PERMIT2, your balance) for each stock whose Permit2 allowance is too low (never unlimited)
 *   - ONE Permit2 batch signature naming BasketSell as spender, exact amounts, the swap's own deadline
 *   - ONE call to BasketSell.sell, which pays the USDC to the signer and nothing else
 * Every leg (token, amount, pool, minimum out) is copied from the checked router call, never invented here.
 * Off until NEXT_PUBLIC_BASKET_SELL is set to the deployed contract.
 */
import {
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  isAddressEqual,
  toFunctionSelector,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { AERODROME_ROUTER, routerMulticallAbi, slipstreamRouterAbi } from "@/lib/aerodrome";
import { USDC_BASE } from "@/lib/constants";
import type { PlanCall } from "@/lib/permit";

export const PERMIT2: Address = getAddress("0x000000000022D473030F116dDEE9F6B43aC78BA3");
const raw = process.env.NEXT_PUBLIC_BASKET_SELL;
export const BASKET_SELL: Address | undefined = raw && isAddress(raw) ? getAddress(raw) : undefined;

export const basketSellAbi = [
  {
    type: "function",
    name: "sell",
    stateMutability: "nonpayable",
    inputs: [
      {
        type: "tuple",
        name: "permit",
        components: [
          { type: "tuple[]", name: "permitted", components: [{ type: "address", name: "token" }, { type: "uint256", name: "amount" }] },
          { type: "uint256", name: "nonce" },
          { type: "uint256", name: "deadline" },
        ],
      },
      { type: "bytes", name: "sig" },
      { type: "tuple[]", name: "legs", components: [{ type: "int24", name: "tickSpacing" }, { type: "uint256", name: "minUsdc" }] },
      { type: "uint256", name: "deadline" },
    ],
    outputs: [{ type: "uint256", name: "usdcOut" }],
  },
] as const;

const PERMIT2_BATCH_TYPES = {
  PermitBatchTransferFrom: [
    { name: "permitted", type: "TokenPermissions[]" },
    { name: "spender", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
  TokenPermissions: [
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
  ],
} as const;

const ROUTER_MULTICALL = toFunctionSelector(routerMulticallAbi[0]).toLowerCase();

type Leg = { token: Address; amount: bigint; tickSpacing: number; minUsdc: bigint; deadline: bigint };

/** The stock -> USDC legs of a router call, or undefined if it is anything else. */
function sellLegs(c: PlanCall, account: Address): Leg[] | undefined {
  if (!isAddressEqual(c.to, AERODROME_ROUTER) || BigInt(c.value ?? "0x0") !== 0n) return undefined;
  try {
    const inner: readonly Hex[] =
      c.data.slice(0, 10).toLowerCase() === ROUTER_MULTICALL ? decodeFunctionData({ abi: routerMulticallAbi, data: c.data }).args[0] : [c.data];
    const legs = inner.map((d) => {
      const { functionName, args } = decodeFunctionData({ abi: slipstreamRouterAbi, data: d });
      if (functionName !== "exactInputSingle") throw new Error("not a single sell");
      const p = args[0];
      if (!isAddressEqual(p.tokenOut, USDC_BASE) || !isAddressEqual(p.recipient, account) || p.amountOutMinimum === 0n) throw new Error("not a sell to you");
      return { token: getAddress(p.tokenIn), amount: p.amountIn, tickSpacing: Number(p.tickSpacing), minUsdc: p.amountOutMinimum, deadline: p.deadline };
    });
    const unique = new Set(legs.map((l) => l.token.toLowerCase()));
    return legs.length >= 2 && legs.length <= 10 && unique.size === legs.length && !unique.has(USDC_BASE.toLowerCase()) ? legs : undefined;
  } catch {
    return undefined;
  }
}

function routerApprovalOf(c: PlanCall): Address | undefined {
  try {
    const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
    return d.functionName === "approve" && isAddressEqual(d.args[0], AERODROME_ROUTER) ? getAddress(c.to) : undefined;
  } catch {
    return undefined;
  }
}

function randomNonce(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(31)); // Permit2 unordered nonce, 248 random bits
  return BigInt("0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
}

/**
 * Rewrites the plan when it pays off (2+ stock approvals to the router would otherwise mean 2+ signatures).
 * Returns the plan unchanged when it doesn't apply. A rejected signature throws.
 */
export async function toBasketSell(wc: WalletClient, account: Address, calls: PlanCall[], onSign?: (text: string) => void): Promise<PlanCall[]> {
  if (!BASKET_SELL) return calls;
  const k = calls.findIndex((c) => sellLegs(c, account));
  if (k === -1) return calls;
  const legs = sellLegs(calls[k], account)!;
  const tokens = new Set(legs.map((l) => l.token.toLowerCase()));
  const routerApprovals = calls.filter((c, i) => i < k && tokens.has(routerApprovalOf(c)?.toLowerCase() ?? "-"));
  if (routerApprovals.length < 2) return calls; // 0 or 1 signature already: nothing to win

  // Permit2 allowance = what you hold of that stock, never unlimited. Permit2 still needs your exact-amount
  // signature for every sell; this only caps what any Permit2 signature could ever reach.
  const [allowances, balances] = await Promise.all([
    Promise.all(legs.map((l) => publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "allowance", args: [account, PERMIT2] }))),
    Promise.all(legs.map((l) => publicClient.readContract({ address: l.token, abi: erc20Abi, functionName: "balanceOf", args: [account] }))),
  ]);
  const setup: PlanCall[] = legs
    .filter((l, i) => allowances[i] < l.amount)
    .map((l) => {
      const i = legs.indexOf(l);
      const cap = balances[i] > l.amount ? balances[i] : l.amount;
      return { to: l.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [PERMIT2, cap] }), label: "Allow Permit2", checked: true };
    });

  const deadline = legs.reduce((m, l) => (l.deadline < m ? l.deadline : m), legs[0].deadline);
  const permit = { permitted: legs.map((l) => ({ token: l.token, amount: l.amount })), nonce: randomNonce(), deadline };
  onSign?.("Sign in wallet · 1 signature for all · No gas");
  const sig = await wc.signTypedData({
    account,
    domain: { name: "Permit2", chainId: base.id, verifyingContract: PERMIT2 },
    types: PERMIT2_BATCH_TYPES,
    primaryType: "PermitBatchTransferFrom",
    message: { ...permit, spender: BASKET_SELL },
  });
  const sell: PlanCall = {
    to: BASKET_SELL,
    data: encodeFunctionData({
      abi: basketSellAbi,
      functionName: "sell",
      args: [permit, sig, legs.map((l) => ({ tickSpacing: l.tickSpacing, minUsdc: l.minUsdc })), deadline],
    }),
    label: calls[k].label,
    checked: true,
  };
  const out: PlanCall[] = [];
  calls.forEach((c, i) => {
    if (routerApprovals.includes(c)) return;
    if (i === k) out.push(...setup, sell);
    else out.push(c);
  });
  return out;
}
