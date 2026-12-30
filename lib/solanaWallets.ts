"use client";
/**
 * Solana wallets in this browser. They announce themselves through the Wallet Standard, so Phantom, Solflare, Backpack,
 * MetaMask and others work the same way, in extensions and inside a wallet's own browser. No package needed.
 */
import { useSyncExternalStore } from "react";
import { isSolAddress, isSolSignature, toBase58 } from "@/lib/solanaTx";

type Account = { address: string; chains: readonly string[]; features: readonly string[] };
type Standard = {
  name: string;
  icon?: string;
  chains: readonly string[];
  accounts: readonly Account[];
  features: {
    "standard:connect"?: { connect: (i?: { silent?: boolean }) => Promise<{ accounts: readonly Account[] }> };
    "standard:events"?: { on: (e: "change", f: () => void) => () => void };
    "solana:signAndSendTransaction"?: {
      signAndSendTransaction: (i: { account: Account; transaction: Uint8Array; chain: string; options?: { preflightCommitment?: string } }) => Promise<readonly { signature: Uint8Array }[]>;
    };
  };
};
export type SolanaWallet = { name: string; icon?: string; wallet: Standard };

const CHAIN = "solana:mainnet";
const SEND = "solana:signAndSendTransaction";
let found: SolanaWallet[] = [];
const NONE: SolanaWallet[] = [];
const subs = new Set<() => void>();
let on = false;

function start() {
  if (on) return;
  on = true;
  const api = Object.freeze({
    register: (...wallets: Standard[]) => {
      for (const w of wallets) {
        if (typeof w?.name !== "string" || !w.chains?.includes(CHAIN) || !w.features?.["standard:connect"] || !w.features[SEND] || found.some((f) => f.name === w.name)) continue;
        found = [...found, { name: w.name.slice(0, 30), icon: w.icon?.startsWith("data:image/") ? w.icon : undefined, wallet: w }];
      }
      subs.forEach((f) => f());
      return () => {};
    },
  });
  window.addEventListener("wallet-standard:register-wallet", (e) => {
    try {
      (e as CustomEvent<(a: typeof api) => void>).detail(api);
    } catch {}
  });
  window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
}
export const useSolanaWallets = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      start();
      return () => subs.delete(f);
    },
    () => found,
    () => NONE,
  );

const usable = (l: readonly Account[]) => l.find((a) => a.chains.includes(CHAIN) && a.features.includes(SEND) && isSolAddress(a.address));

/** `silent`: only if this site was allowed before, without a popup. */
export async function connectSolana(w: SolanaWallet, silent = false): Promise<string | undefined> {
  const { accounts } = await w.wallet.features["standard:connect"]!.connect(silent ? { silent: true } : undefined);
  return usable(accounts.length ? accounts : w.wallet.accounts)?.address;
}
/** Tells when the person picks another account in the wallet, or locks it. */
export const onSolanaChange = (w: SolanaWallet, f: (address: string | undefined) => void) => w.wallet.features["standard:events"]?.on("change", () => f(usable(w.wallet.accounts)?.address)) ?? (() => {});

/** The wallet signs and sends. Returns the signature, Solana's transaction hash. */
export async function sendSolana(w: SolanaWallet, address: string, transaction: Uint8Array): Promise<string> {
  const account = w.wallet.accounts.find((a) => a.address === address);
  if (!account) throw new Error("The wallet changed. Get a new price.");
  const [r] = await w.wallet.features[SEND]!.signAndSendTransaction({ account, transaction, chain: CHAIN, options: { preflightCommitment: "confirmed" } });
  const s = toBase58(r.signature);
  if (!isSolSignature(s)) throw new Error("The wallet gave no transaction. Check its activity before you try again.");
  return s;
}
