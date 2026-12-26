"use client";
/**
 * Dollar value held per stock (wallet and BasketVault, at NAV). `held` is undefined until every balance of this very
 * wallet is known: a balance that couldn't be read is never shown as zero, and another wallet's is never shown at all.
 */
import { useCallback, useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import type { StockInfo } from "@/components/BasketDesk";
import { totalHeld } from "@/lib/basketVault";

export function useHeldUsd(address: Address | undefined, stocks: Record<string, StockInfo>, symbols: string[], again?: unknown) {
  const key = symbols.join();
  const [last, setLast] = useState<{ of: Address; key: string; usd: Record<string, number> }>();
  /** Reads the balances now. Throws when one of them can't be read. */
  const read = useCallback(async () => {
    const rows = await Promise.all(
      key.split(",").map(async (s) => {
        const st = stocks[s];
        if (!address || !st?.address) return [s, 0] as const;
        return [s, Number(formatUnits(await totalHeld(address, st.address as Address), st.decimals ?? 8)) * (st.nav ?? 0)] as const;
      }),
    );
    return Object.fromEntries(rows) as Record<string, number>;
  }, [address, stocks, key]);
  useEffect(() => {
    if (!address) return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const go = () =>
      void read().then(
        (usd) => live && setLast({ of: address, key, usd }),
        () => live && (retry = setTimeout(go, 4_000)),
      );
    go();
    return () => {
      live = false;
      clearTimeout(retry);
    };
  }, [address, key, read, again]);
  return { held: last && last.of === address && last.key === key ? last.usd : undefined, read };
}
