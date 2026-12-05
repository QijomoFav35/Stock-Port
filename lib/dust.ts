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
import { erc20Abi, formatUnits, getAddress, isAddressEqual, type Address, type Hex } from "viem";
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

/**
 * Priced ERC-20 balances in `wallet`, biggest first. Unpriced tokens count as spam and are left out.
 * Blockscout first (every token, with prices). If it refuses or times out (it rate-limits shared server IPs), fall back
 * to reading balances of popular Base tokens straight from the chain, priced by DexScreener and Chainlink.
 */
export async function scanDust(wallet: Address): Promise<{ tokens: DustToken[]; hidden: number }> {
  if (process.env.DEBANK_ACCESS_KEY) {
    try {
      return await scanDebank(wallet, process.env.DEBANK_ACCESS_KEY);
    } catch (e) {
      console.warn("dust-scan: debank failed:", (e as Error).message?.slice(0, 120));
    }
  }
  try {
    return await scanBlockscout(wallet);
  } catch (e) {
    console.warn("dust-scan: blockscout failed, using onchain fallback:", (e as Error).message?.slice(0, 120));
    return scanOnchain(wallet);
  }
}

/**
 * Same source Rabby uses: DeBank's token list, "core" tokens only (DeBank's curated, priced set), so spam never shows.
 * Optional, server env DEBANK_ACCESS_KEY (paid DeBank Cloud units). docs.cloud.debank.com/en/readme/api-pro-reference/user
 */
async function scanDebank(wallet: Address, key: string): Promise<{ tokens: DustToken[]; hidden: number }> {
  const res = await fetch(`https://pro-openapi.debank.com/v1/user/token_list?id=${wallet}&chain_id=base&is_all=true`, {
    headers: { accept: "application/json", AccessKey: key },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`debank ${res.status}`);
  const list = (await res.json()) as { id?: string; symbol?: string; name?: string; decimals?: number; raw_amount?: number | string; price?: number; is_core?: boolean; logo_url?: string }[];
  const tokens: DustToken[] = [];
  let hidden = 0;
  for (const t of Array.isArray(list) ? list : []) {
    if (!t.id || !/^0x[0-9a-fA-F]{40}$/.test(t.id)) continue; // "base" = native ETH, not a token
    const token = getAddress(t.id);
    if (isAddressEqual(token, USDC_BASE) || isStock(token)) continue;
    if (!t.is_core || !t.price) {
      hidden++;
      continue;
    }
    const decimals = Number(t.decimals ?? 18);
    const balance = BigInt(typeof t.raw_amount === "string" ? t.raw_amount.split(".")[0] : Math.floor(Number(t.raw_amount ?? 0)).toLocaleString("en-US", { useGrouping: false }));
    if (balance === 0n) continue;
    const usd = Number(formatUnits(balance, decimals)) * t.price;
    if (usd < 0.01) continue;
    tokens.push({
      token,
      symbol: (t.symbol ?? "?").slice(0, 16),
      name: (t.name ?? "").slice(0, 40),
      decimals,
      balance: balance.toString(),
      usd,
      icon: t.logo_url && t.logo_url.startsWith("https://") ? t.logo_url : undefined,
    });
  }
  tokens.sort((a, b) => b.usd - a.usd);
  return { tokens, hidden };
}

async function blockscoutPage(url: string): Promise<Response> {
  let last: Response | undefined;
  for (let i = 0; i < 2; i++) {
    last = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "StockPort/1.0 (+https://www.stockport.pro)" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (last.ok || last.status === 404) return last;
    await new Promise((r) => setTimeout(r, 800));
  }
  return last!;
}

async function scanBlockscout(wallet: Address): Promise<{ tokens: DustToken[]; hidden: number }> {
  const tokens: DustToken[] = [];
  let hidden = 0;
  let next = "";
  for (let page = 0; page < 4; page++) {
    const res = await blockscoutPage(`${BLOCKSCOUT}/addresses/${wallet}/tokens?type=ERC-20${next}`);
    if (res.status === 404) break; // a fresh wallet Blockscout has never seen
    if (!res.ok) throw new Error(`blockscout ${res.status}`);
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

/** Popular Base tokens, each checked onchain (symbol and decimals) on 2026-12-05. Used only when Blockscout is down. */
const KNOWN: { token: Address; symbol: string; decimals: number; peg?: "usd" | "eth" }[] = [
  { token: "0x4200000000000000000000000000000000000006", symbol: "WETH", decimals: 18, peg: "eth" },
  { token: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", symbol: "cbETH", decimals: 18 },
  { token: "0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452", symbol: "wstETH", decimals: 18 },
  { token: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", symbol: "cbBTC", decimals: 8 },
  { token: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", symbol: "DAI", decimals: 18, peg: "usd" },
  { token: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", symbol: "USDT", decimals: 6, peg: "usd" },
  { token: "0x940181a94A35A4569E4529A3CDfB74e38FD98631", symbol: "AERO", decimals: 18 },
  { token: "0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed", symbol: "DEGEN", decimals: 18 },
  { token: "0x532f27101965dd16442E59d40670FaF5eBB142E4", symbol: "BRETT", decimals: 18 },
  { token: "0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4", symbol: "TOSHI", decimals: 18 },
  { token: "0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b", symbol: "VIRTUAL", decimals: 18 },
  { token: "0x1111111111166b7FE7bd91427724B487980aFc69", symbol: "ZORA", decimals: 18 },
  { token: "0x22aF33FE49fD1Fa80c7149773dDe5890D3c76F3b", symbol: "BNKR", decimals: 18 },
  { token: "0xA88594D404727625A9437C3f886C7643872296AE", symbol: "WELL", decimals: 18 },
  { token: "0x9a26F5433671751C3276a065f57e5a02D2817973", symbol: "KEYCAT", decimals: 18 },
  { token: "0x98d0baa52b2D063E780DE12F615f963Fe8537553", symbol: "KAITO", decimals: 18 },
  { token: "0x52b492a33E447Cdb854c7FC19F1e57E8BfA1777D", symbol: "PEPE", decimals: 18 },
  { token: "0x6921B130D297cc43754afba22e5EAc0FBf8Db75b", symbol: "doginme", decimals: 18 },
  { token: "0x768BE13e1680b5ebE0024C42c896E3dB59ec0149", symbol: "SKI", decimals: 9 },
  { token: "0x7d49a065D17d6d4a55dc13649901fdBB98B2AFBA", symbol: "SUSHI", decimals: 18 },
  { token: "0x0578d8A44db98B23BF096A382e016e29a5Ce0ffe", symbol: "HIGHER", decimals: 18 },
  { token: "0x1C7a460413dD4e964f96D8dFC56E7223cE88CD85", symbol: "SEAM", decimals: 18 },
  { token: "0x3055913c90Fcc1A6CE9a358911721eEb942013A1", symbol: "Cake", decimals: 18 },
  { token: "0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842", symbol: "MORPHO", decimals: 18 },
];
const MIN_LIQUIDITY_USD = 20_000;

/** USD price per token from DexScreener's deepest Base pair (at least $20k liquidity). Empty map on any failure. */
async function dexPrices(tokens: Address[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (tokens.length === 0) return out;
  try {
    const res = await fetch(`https://api.dexscreener.com/tokens/v1/base/${tokens.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return out;
    const pairs = (await res.json()) as { baseToken?: { address?: string }; priceUsd?: string; liquidity?: { usd?: number } }[];
    const best = new Map<string, number>();
    for (const p of Array.isArray(pairs) ? pairs : []) {
      const a = p.baseToken?.address?.toLowerCase();
      const price = Number(p.priceUsd);
      const liq = p.liquidity?.usd ?? 0;
      if (!a || !price || liq < MIN_LIQUIDITY_USD || liq <= (best.get(a) ?? 0)) continue;
      best.set(a, liq);
      out.set(a, price);
    }
  } catch {}
  return out;
}

async function scanOnchain(wallet: Address): Promise<{ tokens: DustToken[]; hidden: number }> {
  const bals = await publicClient.multicall({
    allowFailure: true,
    contracts: KNOWN.map((k) => ({ address: k.token, abi: erc20Abi, functionName: "balanceOf", args: [wallet] }) as const),
  });
  const held = KNOWN.map((k, i) => ({ k, bal: bals[i].status === "success" ? (bals[i].result as bigint) : 0n })).filter((x) => x.bal > 0n);
  if (held.length === 0) return { tokens: [], hidden: 0 };
  const [prices, eth] = await Promise.all([
    dexPrices(held.filter((x) => !x.k.peg).map((x) => x.k.token)),
    held.some((x) => x.k.peg === "eth") ? ethUsd().catch(() => 0) : Promise.resolve(0),
  ]);
  const tokens: DustToken[] = [];
  for (const { k, bal } of held) {
    const rate = k.peg === "usd" ? 1 : k.peg === "eth" ? eth : prices.get(k.token.toLowerCase());
    if (!rate) continue;
    const usd = Number(formatUnits(bal, k.decimals)) * rate;
    if (usd < 0.01) continue;
    tokens.push({ token: getAddress(k.token), symbol: k.symbol, name: k.symbol, decimals: k.decimals, balance: bal.toString(), usd });
  }
  tokens.sort((a, b) => b.usd - a.usd);
  return { tokens, hidden: 0 };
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
