/**
 * BasketVault (contracts/BasketVault.sol): baskets held under the user's own address in an ownerless contract, so
 * selling or rotating a basket is ONE transaction on every wallet, with no per-stock approvals or signatures.
 *
 * Used only for wallets that can't batch calls (no EIP-5792), and only when NEXT_PUBLIC_BASKET_VAULT is set.
 * Every leg (token, amount, pool, minimum out) is copied from a router call that lib/txGuard.ts already checked;
 * nothing is invented here. The vault only ever touches msg.sender's own balance.
 */
import {
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  isAddressEqual,
  pad,
  toFunctionSelector,
  type Address,
  type Hex,
} from "viem";
import { publicClient } from "@/lib/publicClient";
import { AERODROME_ROUTER, routerMulticallAbi, slipstreamRouterAbi } from "@/lib/aerodrome";
import { USDC_BASE } from "@/lib/constants";

const raw = process.env.NEXT_PUBLIC_BASKET_VAULT;
export const BASKET_VAULT: Address | undefined = raw && isAddress(raw) ? getAddress(raw) : undefined;

const buyLeg = [
  { type: "address", name: "token" },
  { type: "int24", name: "tickSpacing" },
  { type: "uint256", name: "usdcIn" },
  { type: "uint256", name: "minOut" },
] as const;
const sellLeg = [
  { type: "address", name: "token" },
  { type: "int24", name: "tickSpacing" },
  { type: "uint256", name: "amount" },
  { type: "uint256", name: "minUsdc" },
] as const;

export const basketVaultAbi = [
  {
    type: "function",
    name: "buy",
    stateMutability: "nonpayable",
    inputs: [
      { type: "tuple[]", name: "legs", components: buyLeg },
      { type: "uint256", name: "deadline" },
      {
        type: "tuple",
        name: "permit",
        components: [
          { type: "uint256", name: "value" },
          { type: "uint256", name: "deadline" },
          { type: "uint8", name: "v" },
          { type: "bytes32", name: "r" },
          { type: "bytes32", name: "s" },
        ],
      },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "sell",
    stateMutability: "nonpayable",
    inputs: [
      { type: "tuple[]", name: "legs", components: sellLeg },
      { type: "uint256", name: "deadline" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "rotate",
    stateMutability: "nonpayable",
    inputs: [
      { type: "tuple[]", name: "sells", components: sellLeg },
      { type: "tuple[]", name: "buys", components: buyLeg },
      { type: "uint256", name: "deadline" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "withdraw",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address[]", name: "tokens" },
      { type: "uint256[]", name: "amounts" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ type: "address" }, { type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

/** What `holder` keeps in the vault, per token (0 when the vault is off). */
export async function vaultBalances(holder: Address, tokens: Address[]): Promise<bigint[]> {
  if (!BASKET_VAULT) return tokens.map(() => 0n);
  return Promise.all(
    tokens.map((t) => publicClient.readContract({ address: BASKET_VAULT!, abi: basketVaultAbi, functionName: "balanceOf", args: [holder, t] })),
  );
}

const ROUTER_MULTICALL = toFunctionSelector(routerMulticallAbi[0]).toLowerCase();

type Swap = { tokenIn: Address; tokenOut: Address; tickSpacing: number; recipient: Address; deadline: bigint; amountIn: bigint; min: bigint };

/** The exactInputSingle swaps inside one router call, or undefined if it is anything else. */
function routerSwaps(c: { to: Address; data: Hex; value?: Hex | string }): Swap[] | undefined {
  if (!isAddressEqual(c.to, AERODROME_ROUTER) || BigInt(c.value ?? "0x0") !== 0n) return undefined;
  try {
    const inner: readonly Hex[] =
      c.data.slice(0, 10).toLowerCase() === ROUTER_MULTICALL ? decodeFunctionData({ abi: routerMulticallAbi, data: c.data }).args[0] : [c.data];
    return inner.map((d) => {
      const { functionName, args } = decodeFunctionData({ abi: slipstreamRouterAbi, data: d });
      if (functionName !== "exactInputSingle") throw new Error("not a single swap");
      const p = args[0];
      return {
        tokenIn: getAddress(p.tokenIn),
        tokenOut: getAddress(p.tokenOut),
        tickSpacing: Number(p.tickSpacing),
        recipient: getAddress(p.recipient),
        deadline: p.deadline,
        amountIn: p.amountIn,
        min: p.amountOutMinimum,
      };
    });
  } catch {
    return undefined;
  }
}

const minDeadline = (s: Swap[]) => s.reduce((m, x) => (x.deadline < m ? x.deadline : m), s[0].deadline);
const isUsdc = (a: Address) => isAddressEqual(a, USDC_BASE);

/** USDC -> stock buys to `account`, 2+ legs, each with a minimum out. */
export function basketBuySwaps(calls: { to: Address; data: Hex; value?: Hex | string }[], account: Address): Swap[] | undefined {
  const router = calls.filter((c) => isAddressEqual(c.to, AERODROME_ROUTER));
  if (router.length !== 1) return undefined;
  const s = routerSwaps(router[0]);
  if (!s || s.length < 2 || s.length > 12) return undefined;
  if (!s.every((x) => isUsdc(x.tokenIn) && !isUsdc(x.tokenOut) && isAddressEqual(x.recipient, account) && x.min > 0n)) return undefined;
  return s;
}

/** stock -> USDC sells to `account`, each with a minimum out. */
function basketSellSwaps(calls: { to: Address; data: Hex; value?: Hex | string }[], account: Address): Swap[] | undefined {
  const all: Swap[] = [];
  for (const c of calls) {
    const s = routerSwaps(c);
    if (!s) return undefined; // a leg that isn't an Aerodrome single swap can't be sold from the vault
    all.push(...s);
  }
  if (!all.length || all.length > 12) return undefined;
  if (!all.every((x) => !isUsdc(x.tokenIn) && isUsdc(x.tokenOut) && isAddressEqual(x.recipient, account) && x.min > 0n)) return undefined;
  return all;
}

export type Permit = { value: bigint; deadline: bigint; v: number; r: Hex; s: Hex };
export const NO_PERMIT: Permit = { value: 0n, deadline: 0n, v: 0, r: pad("0x0"), s: pad("0x0") };

/** vault.buy for a checked basket buy. */
export function vaultBuyCall(swaps: Swap[], permit: Permit): { to: Address; data: Hex } {
  return {
    to: BASKET_VAULT!,
    data: encodeFunctionData({
      abi: basketVaultAbi,
      functionName: "buy",
      args: [swaps.map((x) => ({ token: x.tokenOut, tickSpacing: x.tickSpacing, usdcIn: x.amountIn, minOut: x.min })), minDeadline(swaps), permit],
    }),
  };
}

/** vault.sell for checked router sell calls (quoted against the vault balance). Undefined if a leg can't go via the vault. */
export function vaultSellCall(calls: { to: Address; data: Hex; value?: Hex | string }[], account: Address): { to: Address; data: Hex } | undefined {
  const s = basketSellSwaps(calls, account);
  if (!s || !BASKET_VAULT) return undefined;
  return {
    to: BASKET_VAULT,
    data: encodeFunctionData({
      abi: basketVaultAbi,
      functionName: "sell",
      args: [s.map((x) => ({ token: x.tokenIn, tickSpacing: x.tickSpacing, amount: x.amountIn, minUsdc: x.min })), minDeadline(s)],
    }),
  };
}

/**
 * vault.rotate for a checked rotate quote. The buy side's USDC split becomes weights (basis points), so the vault
 * spends whatever the sells really produced; each buy keeps its quoted minimum out, which was priced on the sells'
 * guaranteed minimum, so a better fill only buys more.
 */
export function vaultRotateCall(
  sellCalls: { to: Address; data: Hex; value?: Hex | string }[],
  buyCalls: { to: Address; data: Hex; value?: Hex | string }[],
  account: Address,
): { to: Address; data: Hex } | undefined {
  const sells = basketSellSwaps(sellCalls, account);
  const buys = basketBuySwapsLoose(buyCalls, account);
  if (!sells || !buys || !BASKET_VAULT) return undefined;
  const total = buys.reduce((t, x) => t + x.amountIn, 0n);
  if (total === 0n) return undefined;
  let used = 0n;
  const weights = buys.map((x, i) => {
    const w = i === buys.length - 1 ? 10_000n - used : (x.amountIn * 10_000n) / total;
    used += w;
    return w;
  });
  if (weights.some((w) => w <= 0n)) return undefined;
  return {
    to: BASKET_VAULT,
    data: encodeFunctionData({
      abi: basketVaultAbi,
      functionName: "rotate",
      args: [
        sells.map((x) => ({ token: x.tokenIn, tickSpacing: x.tickSpacing, amount: x.amountIn, minUsdc: x.min })),
        buys.map((x, i) => ({ token: x.tokenOut, tickSpacing: x.tickSpacing, usdcIn: weights[i], minOut: x.min })),
        minDeadline([...sells, ...buys]),
      ],
    }),
  };
}

/** Like basketBuySwaps but allows a single leg (a rotate can go into a one-stock basket). */
function basketBuySwapsLoose(calls: { to: Address; data: Hex; value?: Hex | string }[], account: Address): Swap[] | undefined {
  const all: Swap[] = [];
  for (const c of calls) {
    const s = routerSwaps(c);
    if (!s) return undefined;
    all.push(...s);
  }
  if (!all.length || all.length > 12) return undefined;
  if (!all.every((x) => isUsdc(x.tokenIn) && !isUsdc(x.tokenOut) && isAddressEqual(x.recipient, account) && x.min > 0n)) return undefined;
  return all;
}

export function vaultWithdrawCall(tokens: Address[], amounts: bigint[]): { to: Address; data: Hex } {
  return { to: BASKET_VAULT!, data: encodeFunctionData({ abi: basketVaultAbi, functionName: "withdraw", args: [tokens, amounts] }) };
}

/** What `holder` owns of `token`: wallet balance plus what the vault holds for them. */
export async function totalHeld(holder: Address, token: Address): Promise<bigint> {
  const [w, v] = await Promise.all([
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [holder] }),
    BASKET_VAULT ? publicClient.readContract({ address: BASKET_VAULT, abi: basketVaultAbi, functionName: "balanceOf", args: [holder, token] }) : Promise.resolve(0n),
  ]);
  return w + v;
}
