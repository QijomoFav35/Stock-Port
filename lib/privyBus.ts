"use client";
/**
 * Privy loads after the page is usable (components/PrivyLayer.tsx), so its ~400 kB never blocks the first paint.
 * The rest of the app talks to it through window events and this tiny store, without importing Privy.
 */
import { useSyncExternalStore } from "react";

export const PRIVY_LOAD = "sp:privy-load";
export const PRIVY_LOGIN = "sp:privy-login";
export const PRIVY_LOGOUT = "sp:privy-logout";
export const PRIVY_FUND = "sp:privy-fund";

type State = { ready: boolean; authenticated: boolean };
let state: State = { ready: false, authenticated: false };
const subs = new Set<() => void>();

export function setPrivyState(next: State) {
  if (next.ready === state.ready && next.authenticated === state.authenticated) return;
  state = next;
  subs.forEach((f) => f());
}

export function usePrivyState(): State {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
    () => ({ ready: false, authenticated: false }),
  );
}

/** Open Privy's sign-in, loading Privy first if it hasn't loaded yet. */
export function privyLogin() {
  if (state.ready) return window.dispatchEvent(new Event(PRIVY_LOGIN));
  (window as { __spLoginQueued?: boolean }).__spLoginQueued = true;
  window.dispatchEvent(new Event(PRIVY_LOAD));
}

export const privyLogout = () => window.dispatchEvent(new Event(PRIVY_LOGOUT));

export type FundRequest = { address: string; amount: string };

/** Open Privy's add-funds window (card, exchange or another wallet) for USDC on Base, loading Privy first if needed. */
export function privyFund(req: FundRequest) {
  if (state.ready) return window.dispatchEvent(new CustomEvent<FundRequest>(PRIVY_FUND, { detail: req }));
  (window as { __spFundQueued?: FundRequest }).__spFundQueued = req;
  window.dispatchEvent(new Event(PRIVY_LOAD));
}
