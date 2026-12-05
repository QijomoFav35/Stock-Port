/**
 * Dust Sweep (server side): find small token balances in a wallet, quote selling each one for USDC
 * through 0x, then quote buying a basket with the USDC that's guaranteed to come out.
 *
 * Modeled on Rabby's Convert Dust: value threshold chips, priced tokens only (unpriced = spam,
 * hidden), skip a token when there's no route, the gas is worth more than the token, or the price
 * impact is over 10%. Unlike Rabby (which signs in the wallet itself), a website asks the wallet
 * for every call, so the client sends everything as one EIP-5792 batch when the wallet supports it.
 *
 * Balances and prices: Blockscout's public API (no key). Sells: 0x Swap API v2, AllowanceHolder
 * (needs ZEROX_API_KEY). The basket buy reuses the Aerodrome route (lib/basketQuote.ts).
 */
import { formatUnits, getAddress, isAddressEqual, type Address, type Hex } from "viem";
import { USDC_BASE, USDC_DECIMALS } from "@/lib/constants";
import { getZeroExQuote } from "@/lib/zeroEx";
import { quoteBasketBuy, type PortQuote } from "@/lib/basketQuote";
import { getBasket } from "@/lib/baskets";
import { publicClient } from "@/lib/publicClient";

export const ALLOWANCE_HOLDER: Address = getAddress("0x0000000000001fF3684f28c67538d4D072C22734");
/** Most tokens one sweep sells (Rabby has no cap, but each one is an approval and a sell in the bundle). */
export const MAX_DUST_TOKENS = 10;
/** Skip a token when its sell costs more gas than this (Rabby uses $0.10 on L2s). */
const MAX_GAS_USD = 0.1;
/** Skip a token when 0x would pay this much less than its market value (Rabby's default cap). */
const MAX_IMPACT = 0.1;
/** Below this much USDC out, there's nothing worth sweeping into a basket. */
export const MIN_SWEEP_USDC = 0.25;
const ETH_USD_FEED: Address = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";

export const dustEnabled = () => Boolean(process.env.ZEROX_API_KEY);

export type DustToken = {
  token: Address;
  symbol: string;
  name: string;
  decimals: number;
  /** Raw balance (smallest units). */
  balance: string;
  usd: number;
  icon?: string;
};

const BLOCKSCOUT = "https://base.blockscout.com/api/v2";
const isStock = (a: string) => a.toLowerCase().startsWith("0xb2000000000000000000");

type BsItem = {
  value?: string;
  token?: {
    address_hash?: string;
    address?: string;
    symbol?: string;
    name?: string;
    decimals?: string;
    exchange_rate?: string | null;
    icon_url?: string | null;
    reputation?: string | null;
    type?: string;
  };
};

/** Priced ERC-20 balances in `wallet`, biggest first. Unpriced tokens count as spam and are left out. */
export async function scanDust(wallet: Address): Promise<{ tokens: DustToken[]; hidden: number }> {
  const tokens: DustToken[] = [];
  let hidden = 0;
  let next = "";
  for (let page = 0; page < 4; page++) {
    const res = await fetch(`${BLOCKSCOUT}/addresses/${wallet}/tokens?type=ERC-20${next}`, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) break; // a fresh wallet Blockscout has never seen
    if (!res.ok) throw new Error(`Couldn't read the wallet's tokens (${res.status}). Try again in a minute.`);
    const j = (await res.json()) as { items?: BsItem[]; next_page_params?: Record<string, unknown> | null };
    for (const it of j.items ?? []) {
      const t = it.token ?? {};
      const raw = t.address_hash ?? t.address;
      if (!raw || !/^0x[0-9a-fA-F]{40}$/.test(raw)) continue;
      const token = getAddress(raw);
      if (isAddressEqual(token, USDC_BASE) || isStock(token)) continue;
      const balance = BigInt(it.value ?? "0");
      if (balance === 0n) continue;
      const rate = Number(t.exchange_rate);
      if (!rate || !Number.isFinite(rate) || (t.reputation && t.reputation !== "ok")) {
        hidden++;
        continue;
      }
      const decimals = Number(t.decimals ?? 18);
      const usd = Number(formatUnits(balance, decimals)) * rate;
      if (usd < 0.01) continue;
      tokens.push({
        token,
        symbol: (t.symbol ?? "?").slice(0, 16),
        name: (t.name ?? "").slice(0, 40),
        decimals,
        balance: balance.toString(),
        usd,
        icon: t.icon_url && t.icon_url.startsWith("https://") ? t.icon_url : undefined,
      });
    }
    if (!j.next_page_params) break;
    next = "&" + new URLSearchParams(Object.entries(j.next_page_params).map(([k, v]) => [k, String(v)])).toString();
  }
  tokens.sort((a, b) => b.usd - a.usd);
  return { tokens, hidden };
}

export type DustLeg =
  | {
      status: "ok";
      token: Address;
      symbol: string;
      sellAmount: string;
      /** USDC out (6 decimals): expected and guaranteed minimum. */
      buyAmount: string;
      minBuyAmount: string;
      approval: { token: Address; spender: Address; amount: string };
      call: { to: Address; data: Hex; value: Hex };
    }
  | { status: "skip"; token: Address; symbol: string; reason: string };

export type DustQuote = { legs: DustLeg[]; totalUsdc: string; basket: PortQuote; basketId: string; expiresAt: number };

async function ethUsd(): Promise<number> {
  const abi = [
    {
      type: "function",
      name: "latestRoundData",
      stateMutability: "view",
      inputs: [],
      outputs: [
        { type: "uint80" },
        { type: "int256" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint80" },
      ],
    },
  ] as const;
  const r = await publicClient.readContract({ address: ETH_USD_FEED, abi, functionName: "latestRoundData" }).catch(() => undefined);
  return r && r[1] > 0n ? Number(r[1]) / 1e8 : 4000; // feed has 8 decimals; a high guess only makes the gas check stricter
}

/** Quote selling each dust token for USDC, then buying `basketId` with the guaranteed USDC. */
export async function quoteDust(p: {
  taker: Address;
  items: { token: Address; symbol: string; amount: bigint; usd: number }[];
  basketId?: string;
  slippageBps?: number;
}): Promise<DustQuote> {
  const slippageBps = p.slippageBps ?? 300;
  const eth = await ethUsd();
  const legs: DustLeg[] = await Promise.all(
    p.items.slice(0, MAX_DUST_TOKENS).map(async (it): Promise<DustLeg> => {
      const skip = (reason: string): DustLeg => ({ status: "skip", token: it.token, symbol: it.symbol, reason });
      try {
        const q = await getZeroExQuote({ sellToken: it.token, buyToken: USDC_BASE, sellAmount: it.amount, taker: p.taker, slippageBps });
        if (!q.liquidityAvailable || !q.transaction) return skip("No route");
        if (Number(q.tokenMetadata?.sellToken?.sellTaxBps ?? 0) > 0) return skip("Token has a sell tax");
        if (!isAddressEqual(q.transaction.to, ALLOWANCE_HOLDER) || BigInt(q.transaction.value || "0") !== 0n) return skip("Unexpected route");
        const out = Number(q.buyAmount) / 10 ** USDC_DECIMALS;
        if (it.usd > 0 && out < it.usd * (1 - MAX_IMPACT)) return skip("Price impact over 10%");
        const gasUsd = (Number(q.transaction.gas ?? 0) * Number(q.transaction.gasPrice ?? 0) * eth) / 1e18;
        if (gasUsd > MAX_GAS_USD || gasUsd > out) return skip("Gas costs more than it's worth");
        return {
          status: "ok",
          token: it.token,
          symbol: it.symbol,
          sellAmount: it.amount.toString(),
          buyAmount: q.buyAmount,
          minBuyAmount: q.minBuyAmount,
          approval: { token: it.token, spender: ALLOWANCE_HOLDER, amount: it.amount.toString() },
          call: { to: ALLOWANCE_HOLDER, data: q.transaction.data, value: "0x0" },
        };
      } catch (e) {
        console.warn(`[dust] ${it.symbol}: ${(e as Error).message}`);
        return skip("No route");
      }
    }),
  );
  const total = legs.reduce((s, l) => s + (l.status === "ok" ? BigInt(l.minBuyAmount) : 0n), 0n);
  if (total < BigInt(Math.round(MIN_SWEEP_USDC * 10 ** USDC_DECIMALS))) {
    throw new DustError(`Too little to sweep: the tokens that can be sold add up to under $${MIN_SWEEP_USDC}.`, legs);
  }
  const basket = getBasket(p.basketId);
  // Buy with the guaranteed minimum, so the bundle can't run short. Anything above it stays as USDC.
  const basketQuote = await quoteBasketBuy({ legs: basket.legs, total, taker: p.taker, slippageBps, forced: "aerodrome" });
  return { legs, totalUsdc: total.toString(), basket: basketQuote, basketId: basket.id, expiresAt: Date.now() + 30_000 };
}

export class DustError extends Error {
  constructor(message: string, public legs: DustLeg[]) {
    super(message);
  }
}
