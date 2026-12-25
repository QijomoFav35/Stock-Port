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

/**
 * One small note about the last visit, never an address:
 *   "1"  a wallet was connected through a sign-in
 *   "w"  a wallet was connected without a sign-in
 *   "0"  signed in, but the wallet didn't answer last time (locked or removed)
 */
const NOTE = "sp_had_wallet";

/** Is a Privy sign-in saved here? The same test Privy runs itself. Privy deletes these when the sign-in ends. */
function savedSignIn(): boolean {
  if (/(?:^|; )privy-session=[^;]/.test(document.cookie)) return true;
  const refresh = localStorage.getItem("privy:refresh_token");
  return !!localStorage.getItem("privy:token") && !!refresh && !refresh.includes("deprecated");
}

/** Is there a wallet to bring back on this page load? If not, nothing loads and Connect is a plain button. */
export function hadSession(): boolean {
  try {
    const note = localStorage.getItem(NOTE);
    return note === "w" || (note !== "0" && savedSignIn());
  } catch {
    return false;
  }
}

export function noteConnected(signedIn: boolean) {
  try {
    localStorage.setItem(NOTE, signedIn ? "1" : "w");
  } catch {}
}

/** Disconnected, or no wallet answered: the next page load doesn't try again on its own. */
export function noteGone(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(NOTE, "0");
    else localStorage.removeItem(NOTE);
  } catch {}
}

/** Phone wallets reopen the site with these in the address, in the middle of a sign-in. */
export const midSignIn = () => /[?&]privy_(connector|oauth_code)=/.test(window.location.search);
