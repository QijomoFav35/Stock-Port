"use client";
/**
 * One line under a multi-step action when the connected wallet can't bundle calls (no EIP-5792 atomic batch),
 * so the user knows why they'll sign several times and where it's a single confirm.
 */
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { getBaseCapabilities } from "@/lib/walletCaps";

/** true: the wallet bundles calls into one confirm. false: it asks one by one. undefined: not known yet. */
export function useAtomic() {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const [atomic, setAtomic] = useState<boolean>();

  useEffect(() => {
    if (!walletClient || !address) return setAtomic(undefined);
    let dead = false;
    getBaseCapabilities(walletClient, address).then((c) => !dead && setAtomic(c.atomic));
    return () => {
      dead = true;
    };
  }, [walletClient, address]);
  return atomic;
}

export default function BatchHint() {
  const atomic = useAtomic();
  if (atomic !== false) return null;
  return (
    <p className="muted" style={{ fontSize: 13, marginTop: 8, textAlign: "center" }}>
      Quick signatures first, then your wallet confirms each transaction. Every step is simulated first. In Coinbase Wallet or Base app it&apos;s one confirm.
    </p>
  );
}
