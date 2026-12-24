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

/** opening: someone tapped Connect and Privy is still loading. away: Privy looked and no wallet answered (locked, removed or not connected). */
type State = { ready: boolean; authenticated: boolean; opening: boolean; away: boolean };
const START: State = { ready: false, authenticated: false, opening: false, away: false };
let state = START;
const subs = new Set<() => void>();

export function setPrivyState(patch: Partial<State>) {
  const next = { ...state, ...patch };
  if (next.ready) next.opening = false;
  if (next.ready === state.ready && next.authenticated === state.authenticated && next.opening === state.opening && next.away === state.away) return;
  state = next;
  subs.forEach((f) => f());
}

export function usePrivyState(): State {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
    () => START,
  );
}

/** Open Privy's sign-in, loading Privy first if it hasn't loaded yet. */
export function privyLogin() {
  if (state.ready) return window.dispatchEvent(new Event(PRIVY_LOGIN));
  (window as { __spLoginQueued?: boolean }).__spLoginQueued = true;
  setPrivyState({ opening: true });
  setTimeout(() => setPrivyState({ opening: false }), 15_000); // never stuck if Privy can't load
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
