"use client";
/**
 * The connected wallet pill. Tapping it opens a small menu (balances, copy, Basescan, the way out)
 * instead of disconnecting on the spot. Disconnect is the last item.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { erc20Abi, formatUnits, type Address } from "viem";
import CopyIcon from "@/components/CopyIcon";
import Icon from "@/components/Icon";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { shortAddr as short, usd } from "@/lib/format";
import { useTr } from "@/components/LangProvider";

const item = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  width: "100%",
  padding: "10px 12px",
  border: 0,
  borderRadius: 12,
  background: "transparent",
  font: "600 14px var(--font-montserrat), sans-serif",
  color: "var(--ink)",
  cursor: "pointer",
  textAlign: "left",
  textDecoration: "none",
} as const;

export default function WalletMenu({ address, className = "", onDisconnect }: { address: Address; className?: string; onDisconnect: () => void }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const [seen, setBal] = useState<{ of: Address; usdc: number; eth: number }>();
  const [copied, setCopied] = useState(false);
  const bal = seen?.of === address ? seen : undefined;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    Promise.all([
      publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      publicClient.getBalance({ address }),
    ])
      .then(([u, e]) => live && setBal({ of: address, usdc: Number(formatUnits(u, 6)), eth: Number(formatUnits(e, 18)) }))
      .catch(() => undefined);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, address]);

  return (
    <div ref={box} className={className} style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="btn btn-ghost btn-sm" style={{ whiteSpace: "nowrap" }} title={tr(address)}>
        <span className="live" />{tr("Connected")}</button>
      {open && (
        <div
          role="menu"
          className="card"
          style={{ position: "absolute", right: 0, zIndex: 40, marginTop: 8, minWidth: "min(260px, calc(100vw - 32px))", padding: 8 }}
        >
          <div style={{ padding: "8px 12px", fontSize: 13, color: "var(--g60)" }}>
            <div className="num" style={{ color: "var(--ink)", fontWeight: 600 }}>{short(address)}</div>
            <div className="num" style={{ marginTop: 4 }}>
              {bal ? tr(`${usd(bal.usdc)} USDC · ${bal.eth.toFixed(5)} ETH`) : tr("Reading balances…")}
            </div>
          </div>
          <button
            role="menuitem"
            style={item}
            onClick={() =>
              navigator.clipboard?.writeText(address).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                },
                () => undefined,
              )
            }
          >
            <CopyIcon done={copied} />
            {copied ? tr("Copied") : tr("Copy address")}
          </button>
          <a role="menuitem" style={item} href={`https://basescan.org/address/${address}`} target="_blank" rel="noreferrer">
            <Icon name="ph-arrow-up-right" size={18} />{tr("View on Basescan")}</a>
          <Link role="menuitem" style={item} href="/dashboard" onClick={() => setOpen(false)}>
            <Icon name="ph-wallet" size={18} />{tr("Portfolio")}</Link>
          <Link role="menuitem" style={item} href="/baskets?mode=sell#trade" onClick={() => setOpen(false)}>
            <Icon name="ph-arrow-right" size={18} />{tr("Sell to USDC")}</Link>
          <div style={{ borderTop: "1px solid var(--line)", margin: "6px 0" }} />
          <button
            role="menuitem"
            style={{ ...item, color: "var(--red)" }}
            onClick={() => {
              setOpen(false);
              onDisconnect();
            }}
          >{tr("Disconnect")}</button>
        </div>
      )}
    </div>
  );
}
