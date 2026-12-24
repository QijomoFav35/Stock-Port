"use client";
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
