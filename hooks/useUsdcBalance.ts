"use client";
/** USDC in the wallet on Base. undefined while it isn't known. `again` reads it once more when it changes. */
import { useEffect, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { USDC_BASE } from "@/lib/constants";
import { publicClient } from "@/lib/publicClient";

export function useUsdcBalance(address: Address | undefined, again?: unknown) {
  const [last, setLast] = useState<{ of: Address; raw: bigint }>();
  useEffect(() => {
    if (!address) return;
    let live = true;
    publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] }).then(
      (raw) => live && setLast({ of: address, raw }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [address, again]);
  // Never another wallet's balance while this one is being read.
  return last && last.of === address ? last.raw : undefined;
}
