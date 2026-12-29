"use client";
/** The browser asks LI.FI first and our server second, and finds other wallets in this browser to pay from. */
import { useSyncExternalStore } from "react";
import type { Address, EIP1193Provider, Hex } from "viem";
import { BridgeError, getBridgeBalances, getBridgeQuote, getBridgeState, type BridgeAsk, type BridgeBalances, type BridgeQuote, type BridgeState } from "@/lib/bridge";

async function backup<T>(body: object): Promise<T> {
  const res = await fetch("/api/bridge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new BridgeError(j.message ?? "The bridge didn't answer. Try again.");
  return j as T;
}
/** A plain no (no route, failed check) is final. Anything else gets a second try through our server. */
const orBackup = <T,>(first: Promise<T>, body: object) => first.catch((e) => (e instanceof BridgeError ? Promise.reject(e) : backup<T>(body)));

export const askQuote = (ask: BridgeAsk) => orBackup<BridgeQuote>(getBridgeQuote(ask), { do: "quote", ask });
export const askBalances = (payer: Address) => orBackup<BridgeBalances>(getBridgeBalances(payer), { do: "balances", payer });
export const askState = (tx: Hex, chainId: number, toChainId: number) => orBackup<BridgeState>(getBridgeState(tx, chainId, toChainId), { do: "state", tx, chainId, toChainId });

/** Wallet extensions announce themselves (EIP-6963). */
export type OtherWallet = { id: string; name: string; icon?: string; provider: EIP1193Provider };
type Announce = CustomEvent<{ info: { uuid: string; rdns: string; name: string; icon?: string }; provider: EIP1193Provider }>;
let found: OtherWallet[] = [];
const NONE: OtherWallet[] = [];
const subs = new Set<() => void>();
let on = false;
function start() {
  if (on) return;
  on = true;
  window.addEventListener("eip6963:announceProvider", (e) => {
    const { info, provider } = (e as Announce).detail ?? {};
    if (!info?.rdns || !provider || found.some((w) => w.id === info.rdns)) return;
    found = [...found, { id: info.rdns, name: info.name.slice(0, 30), icon: info.icon?.startsWith("data:image/") ? info.icon : undefined, provider }];
    subs.forEach((f) => f());
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}
export const useOtherWallets = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      start();
      return () => subs.delete(f);
    },
    () => found,
    () => NONE,
  );
