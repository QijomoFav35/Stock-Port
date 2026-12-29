"use client";
/**
 * Stocks held for you in BasketVault (lib/basketVault.ts): what is there, what it is worth, and a button that sends
 * all of it back to your wallet in one transaction. Only shown when the vault is on and you hold something in it.
 */
import { useEffect, useState } from "react";
import { formatUnits, type Address, type WalletClient } from "viem";
import { base } from "viem/chains";
import { BASKET_VAULT, vaultBalances, vaultWithdrawCall } from "@/lib/basketVault";
import { withBuilderCode } from "@/lib/attribution";
import { gasFor } from "@/lib/gas";
import { resolveSigner } from "@/lib/signer";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { waitMined } from "@/lib/waitMined";
import { reportTxs } from "@/lib/reportTx";
import { usd } from "@/lib/format";
import type { StockInfo } from "@/components/BasketDesk";
import Success from "@/components/Success";
import Count from "@/components/Count";
import { useTr } from "@/components/LangProvider";

type Row = { s: StockInfo; raw: bigint; amount: number; value: number };

const row = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)" } as const;

export default function VaultCard({
  stocks,
  address,
  walletClient,
  readOnly,
  onChange,
}: {
  stocks: Record<string, StockInfo>;
  address: Address;
  walletClient?: WalletClient;
  readOnly: boolean;
  onChange?: () => void;
}) {
  const tr = useTr();
  const [rows, setRows] = useState<Row[]>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  const [tick, setTick] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!BASKET_VAULT) return;
    let live = true;
    const list = Object.values(stocks).filter((s) => s.address);
    vaultBalances(address, list.map((s) => s.address as Address))
      .then((bals) => {
        if (!live) return;
        setRows(
          list
            .map((s, i) => {
              const amount = Number(formatUnits(bals[i], s.decimals ?? 8));
              return { s, raw: bals[i], amount, value: amount * (s.nav ?? 0) };
            })
            .filter((r) => r.raw > 0n)
            .sort((a, b) => b.value - a.value),
        );
      })
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [address, stocks, tick]);

  if (!BASKET_VAULT || !rows || (rows.length === 0 && !done)) return null;
  const total = rows.reduce((s, r) => s + r.value, 0);

  async function withdrawAll() {
    setBusy(true);
    setMsg("Confirm in wallet");
    try {
      const wc = await resolveSigner(walletClient);
      const c = vaultWithdrawCall(
        rows!.map((r) => r.s.address as Address),
        rows!.map((r) => r.raw),
      );
      const hash = await wc.sendTransaction({ account: address, chain: base, ...(await gasFor(address, c)), to: c.to, value: 0n, data: withBuilderCode(c.data) });
      setMsg("Waiting for confirmation");
      const r = await waitMined(hash);
      if (r.status !== "success") throw new Error(`Withdraw reverted (${hash}). Nothing moved.`);
      reportTxs([r.transactionHash]);
      setMsg(undefined);
      setDone(true);
      setTick((t) => t + 1);
      onChange?.();
    } catch (e) {
      setMsg(isUserRejection(e) ? undefined : shortError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card pad">
      <div className="eyebrow">{tr("In the basket vault")}</div>
      <div className="disp num" style={{ fontSize: "clamp(24px, 7vw, 30px)", margin: "8px 0 4px" }}>
        <Count text={usd(total)} />
      </div>
      <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>{tr("Held under your address so selling or switching a basket is one transaction. No owner can touch it. Only you can sell or withdraw it.")}</p>
      {rows.map(({ s, amount, value }) => (
        <div key={s.symbol} style={row}>
          <div style={{ fontWeight: 600 }}>{tr(s.symbol)}</div>
          <div className="muted num" style={{ fontSize: 13 }}>
            {amount.toLocaleString("en-US", { maximumSignificantDigits: 4 })} · {s.nav ? usd(value) : tr("price unavailable")}
          </div>
        </div>
      ))}
      {!readOnly && (
        <>
          <button
            className="btn btn-ghost"
            style={{ width: "100%", minHeight: 48, marginTop: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={withdrawAll}
          >
            {busy ? (tr(msg) ?? tr("Working…")) : tr("Withdraw all to my wallet")}
          </button>
          {done && <Success kind="withdraw" />}
          {!busy && msg && (
            <p className="muted" role="status" style={{ margin: "8px 0 0", fontSize: 13 }}>
              {tr(msg)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
