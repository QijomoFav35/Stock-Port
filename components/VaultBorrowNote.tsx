"use client";
/** On Borrow: if some stocks sit in BasketVault, say Aave can't see them there and how to bring them back. */
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Address } from "viem";
import { BASKET_VAULT, vaultBalances } from "@/lib/basketVault";
import { STOCK_RESERVES } from "@/lib/aave";
import { useTr } from "@/components/LangProvider";

export default function VaultBorrowNote({ address }: { address?: Address }) {
  const tr = useTr();
  const [syms, setSyms] = useState<string[]>([]);
  useEffect(() => {
    if (!BASKET_VAULT || !address) return setSyms([]);
    let live = true;
    vaultBalances(address, STOCK_RESERVES.map((r) => r.token))
      .then((b) => live && setSyms(STOCK_RESERVES.filter((_, i) => b[i] > 0n).map((r) => r.symbol)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [address]);
  if (!syms.length) return null;
  return (
    <p className="soft" style={{ fontSize: 13, margin: "10px 0 0", padding: 12, borderRadius: 12 }}>{tr.rich("{0} in your basket vault. {1}", syms.join(", "), <Link href="/dashboard">{tr("Withdraw to borrow")}</Link>)}</p>
  );
}
