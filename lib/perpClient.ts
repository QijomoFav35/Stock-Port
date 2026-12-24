"use client";
/** The browser's side of Veranta: this browser's trading key, orders and positions. Loads Veranta's kit only when needed. */
import { erc20Abi, type Address, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { USDC_BASE } from "@/lib/constants";
import { publicClient } from "@/lib/publicClient";
import { assertDelegateMessage, assertOrderCall, type Wanted } from "@/lib/perpGuard";
import { FEE_LIMIT, MARGIN_LIMIT, MAX_GAIN_PCT, PERPS, PERPS_CODE, PERPS_FEE_PCT, SESSION_SECONDS, SLIPPAGE_PCT, type PerpMarket, type PerpOrder, type PerpPosition, type PerpSide, appFee } from "@/lib/perps";

export type Session = { key: Hex; address: Address; expiry: number };
const slot = (trader: Address) => `sp_perps_${trader.toLowerCase()}`;

export function readSession(trader: Address): Session | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(slot(trader)) ?? "null") as Session | null;
    return s && /^0x[0-9a-f]{64}$/i.test(s.key) && s.expiry > Date.now() / 1000 + 300 ? { ...s, address: privateKeyToAddress(s.key) } : undefined;
  } catch {
    return undefined;
  }
}
export function newSession(): Session {
  const key = generatePrivateKey();
  return { key, address: privateKeyToAddress(key), expiry: Math.floor(Date.now() / 1000) + SESSION_SECONDS };
}
/** Throws when the browser refuses to store it: a key that is lost on reload must not be turned on. */
export const saveSession = (trader: Address, s: Session) => localStorage.setItem(slot(trader), JSON.stringify(s));
export const dropSession = (trader: Address) => {
  try {
    localStorage.removeItem(slot(trader));
  } catch {}
};

const kit = () => import("veranta-sdk");
async function client(trader: Address, s?: Session) {
  const { Veranta } = await kit();
  return new Veranta({ trader, env: {}, ...(s ? { privateKey: s.key, ...(PERPS_CODE ? { builderCode: PERPS_CODE, builderFeePercent: PERPS_FEE_PCT } : {}) } : {}) });
}

/** The same kit, but every order it builds is read before the trading key signs it. */
async function guarded(trader: Address, s: Session, want: Wanted) {
  const c = await client(trader, s);
  const send = c.engine.submitPassthrough.bind(c.engine);
  c.engine.submitPassthrough = async (call, options) => {
    assertOrderCall(call, trader, want);
    return send(call, options);
  };
  return c.trade;
}
const raw = (usd: number | string) => BigInt(Math.round(Number(usd) * 1e6));

/** Raw USDC Veranta may still pull for margin and for the app fee. */
export async function allowances(trader: Address) {
  const [margin, fee] = await Promise.all(
    [PERPS.storage, PERPS.feeRegistry].map((s) => publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [trader, s] })),
  );
  return { margin, fee };
}

/** True once Veranta accepts orders from this key for this wallet. */
export async function sessionLive(trader: Address, s: Session): Promise<boolean> {
  const d = await (await client(trader, s)).account.delegationStatus(s.address);
  return d?.isEnabled === true && d?.canDelegatedAction === true;
}

export async function book(trader: Address, markets: PerpMarket[]): Promise<{ positions: PerpPosition[]; orders: PerpOrder[] }> {
  const v = await kit();
  const { positions, limitOrders } = await (await client(trader)).account.positions(trader);
  const names = new Map(markets.map((m) => [m.pair, m.symbol]));
  return {
    positions: positions.flatMap((p) => {
      const symbol = names.get(p.pairIndex);
      if (!symbol) return [];
      const [entry, lev, side] = [v.positionOpenPrice(p), v.positionLeverage(p), v.positionSide(p)];
      const [tp, sl] = [v.positionTp(p), v.positionSl(p)];
      const top = entry * (1 + (side === "long" ? 1 : -1) * (MAX_GAIN_PCT / 100 / lev));
      return [
        {
          id: `${p.pairIndex}-${p.index}`,
          pair: p.pairIndex,
          index: p.index,
          symbol,
          side,
          margin: v.positionCollateral(p),
          lev,
          entry,
          liq: v.positionLiquidationPrice(p),
          cost: v.positionRolloverFee(p) + v.positionUnrealisedFundingFee(p),
          tp: tp > 0 && Math.abs(tp - top) > entry * 0.02 ? tp : undefined,
          sl: sl > 0 ? sl : undefined,
          openedAt: p.openedAt,
        },
      ];
    }),
    orders: limitOrders.flatMap((o) => {
      const symbol = names.get(o.pairIndex);
      if (!symbol) return [];
      return [{ id: `${o.pairIndex}-${o.index}`, pair: o.pairIndex, index: o.index, symbol, side: v.limitOrderSide(o), margin: v.limitOrderCollateral(o), lev: v.limitOrderLeverage(o), price: v.limitOrderPrice(o) }];
    }),
  };
}

export type Ticket = { pair: number; side: PerpSide; margin: string; lev: number; /** Set = limit order. */ limit?: number; tp?: number; sl?: number };
/** Limit orders carry no app fee: Veranta doesn't collect one on them. */
export async function openOrder(trader: Address, s: Session, o: Ticket) {
  const args = { collateral: o.margin, leverage: o.lev, slippagePercent: SLIPPAGE_PCT, takeProfit: o.tp, stopLoss: o.sl };
  const trade = await guarded(trader, s, { kind: "open", pair: o.pair, side: o.side, margin: raw(o.margin), lev: o.lev, limit: o.limit, tp: o.tp, sl: o.sl });
  return o.limit ? trade.limitOpen(o.pair, o.side, { ...args, price: o.limit }) : trade.marketOpen(o.pair, o.side, args);
}
export async function cancelOrder(trader: Address, s: Session, o: PerpOrder) {
  return (await guarded(trader, s, { kind: "cancel", pair: o.pair, index: o.index })).cancelLimitOrder(o.pair, o.index);
}
export async function setTriggers(trader: Address, s: Session, p: PerpPosition, tp?: number, sl?: number) {
  return (await client(trader, s)).trade.updateTpSl(p.pair, p.index, { takeProfit: tp ?? 0, stopLoss: sl ?? 0 });
}
/** Closing must always work: when the wallet can't cover the app fee, the close goes out without one. */
export async function closeOrder(trader: Address, s: Session, p: PerpPosition) {
  const fee = BigInt(Math.ceil(appFee(p.margin * p.lev) * 1.5e6));
  const free =
    !!PERPS_CODE &&
    (await Promise.all([allowances(trader), publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [trader] })]).then(
      ([a, bal]) => a.fee < fee || bal < fee,
      () => true,
    ));
  return (await guarded(trader, s, { kind: "close", pair: p.pair, index: p.index, margin: raw(p.margin) })).marketClose(p.pair, p.index, { collateralToClose: p.margin, openTimestamp: p.openedAt, ...(free ? { builderFeePercent: 0 } : {}) });
}

const PERMIT = [{ type: "function", name: "permit", stateMutability: "nonpayable", inputs: ["address", "address", "uint256", "uint256", "bytes"].map((type) => ({ type })), outputs: [] }] as const;
const NONCES = [{ type: "function", name: "nonces", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const;

/**
 * The same setup for a wallet that confirms one by one and may hold no ETH, like a new email wallet: up to three free
 * signatures, which Veranta sends to Base and pays for. Throws before anything is sent if a signature is refused.
 */
export async function setupBySignature(wc: WalletClient, trader: Address, s: Session, need: { margin: boolean; fee: boolean; key: boolean }, say: (t: string) => void) {
  const v = await kit();
  const { encodeFunctionData } = await import("viem");
  const c = await client(trader, s);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  let nonce = need.margin || need.fee ? await publicClient.readContract({ address: USDC_BASE, abi: NONCES, functionName: "nonces", args: [trader] }) : 0n;
  const total = Number(need.margin) + Number(need.fee) + Number(need.key);
  let n = 0;
  const permits: Hex[] = [];
  for (const [on, spender, value, what] of [
    [need.margin, PERPS.storage, MARGIN_LIMIT, "your trading limit"],
    [need.fee, PERPS.feeRegistry, FEE_LIMIT, "your fee limit"],
  ] as const) {
    if (!on) continue;
    say(`Sign ${++n} of ${total}: ${what}`);
    const signature = await wc.signTypedData({
      account: trader,
      domain: { name: "USD Coin", version: "2", chainId: base.id, verifyingContract: USDC_BASE },
      types: {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      },
      primaryType: "Permit",
      message: { owner: trader, spender, value, nonce: nonce++, deadline },
    });
    permits.push(encodeFunctionData({ abi: PERMIT, functionName: "permit", args: [trader, spender, value, deadline, signature] }));
  }
  if (need.key) {
    say(`Sign ${++n} of ${total}: enable trading`);
    const wallet = v.toSigner(wc);
    // The message comes from Veranta's server, so it is read before the wallet is asked to sign it.
    const careful = {
      address: wallet.address,
      signTypedData: (td: Parameters<typeof wallet.signTypedData>[0]) => {
        assertDelegateMessage(td as never, trader, s);
        return wallet.signTypedData(td);
      },
    } as typeof wallet;
    await c.account.registerDelegate(s.address, s.expiry, careful);
  }
  say("Setting up");
  for (const data of permits) await c.engine.submitPassthrough({ to: USDC_BASE as Address, from: s.address, data, value: "0x0", chainId: base.id, description: "USDC limit" });
}

export { perpPrice } from "@/lib/perpMarkets";

export { GuardError } from "@/lib/perpGuard";
