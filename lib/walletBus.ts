"use client";
/**
 * When to load the wallet code (wagmi, then Privy). Pages that only read never load it on their own. It loads when a
 * wallet page opens, when someone taps Connect or opens the terminal, or when this browser was signed in before.
 */
import { useSyncExternalStore } from "react";

let wanted = false;
const subs = new Set<() => void>();

export function wantWallet() {
  if (wanted) return;
  wanted = true;
  subs.forEach((f) => f());
}

export const useWalletWanted = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => wanted,
    () => false,
  );

/** Was a wallet connected here before, or is there a saved Privy sign-in? Reads flags only, never an address. */
export function hadSession(): boolean {
  try {
    if (localStorage.getItem("sp_had_wallet") === "1") return true;
    return Object.keys(localStorage).some((k) => k === "privy:token" || k === "privy:refresh_token");
  } catch {
    return false;
  }
}
