"use client";
/**
 * Dashboard top: everything the connected wallet owns on Stock Port and the way out of each.
 * Wallet stocks (sell or borrow), USDC and gas, money parked in Earn, Loan Guard and AutoPilot,
 * and which automations are on. Read-only: every action links to the page that does it.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount, useWalletClient } from "wagmi";
import { erc20Abi, formatUnits, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { basketFor } from "@/lib/baskets";
import { usd } from "@/lib/format";
import { useEarn } from "@/hooks/useEarn";
import { useLoanGuard, guardStatus, GUARD_STATUS_LABEL } from "@/hooks/useLoanGuard";
import { useAutoPilot } from "@/hooks/useAutoPilot";
import { useWeekendStop } from "@/hooks/useWeekendStop";
import type { StockInfo } from "@/components/BasketDesk";
import SendUsdc from "@/components/SendUsdc";
import VaultCard from "@/components/VaultCard";

type Wallet = { rows: { s: StockInfo; amount: number; value: number }[]; usdc: number; eth: bigint };

const row = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)" } as const;
const h = { fontWeight: 700, fontSize: 16, margin: "0 0 6px" } as const;

export default function Portfolio({ stocks, pricesDown, viewAs }: { stocks: Record<string, StockInfo>; pricesDown?: boolean; viewAs?: Address }) {
  const { address: connected } = useAccount();
  const { data: connectedClient } = useWalletClient();
  // Looking up another wallet: read-only, no actions that would sign from the connected wallet.
  const address = viewAs ?? connected;
  const walletClient = viewAs ? undefined : connectedClient;
  const readOnly = Boolean(viewAs);
  const earn = useEarn(walletClient, address);
  const guard = useLoanGuard(walletClient, address);
  const pilot = useAutoPilot(walletClient, address);
  const stop = useWeekendStop(walletClient, address);
  const [wallet, setWallet] = useState<Wallet>();
  const [err, setErr] = useState<string>();
  const [sendOpen, setSendOpen] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!address) return setWallet(undefined);
    let live = true;
    const list = Object.values(stocks).filter((s) => s.address);
    Promise.all([
      Promise.all(
        list.map((s) =>
          publicClient
            .readContract({ address: s.address as Address, abi: erc20Abi, functionName: "balanceOf", args: [address] })
            .then((b) => {
              const amount = Number(formatUnits(b, s.decimals ?? 8));
              return { s, amount, value: amount * (s.nav ?? 0) };
            }),
        ),
      ),
      publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      publicClient.getBalance({ address }),
    ])
      .then(([rows, usdc, eth]) => {
        if (!live) return;
        setErr(undefined);
        setWallet({ rows: rows.filter((r) => r.amount > 0).sort((a, b) => b.value - a.value), usdc: Number(formatUnits(usdc, 6)), eth });
      })
      .catch(() => live && setErr("Couldn't read your wallet. Refresh to try again."));
    return () => {
      live = false;
    };
  }, [address, stocks, tick]);

  if (!address) return null;
  if (err) return <p className="err" role="alert">{err}</p>;
  if (pricesDown) {
    return (
      <p className="err" role="alert">
        The stock list is unavailable right now, so your stocks can&apos;t be shown. They are still in your wallet. Try again in a minute.
      </p>
    );
  }
  if (!wallet) return <div className="card pad muted">Reading your wallet…</div>;

  const stockTotal = wallet.rows.reduce((s, r) => s + r.value, 0);
  const earnUsd = earn.state ? Number(formatUnits(earn.state.supplied, 6)) : 0;
  const reserveUsd = guard.state ? Number(formatUnits(guard.state.reserve, 6)) : 0;
  const pilotUsdc = pilot.state ? Number(formatUnits(pilot.state.inside[USDC_BASE.toLowerCase()] ?? 0n, 6)) : 0;
  const pilotStocks = pilot.state ? Object.entries(pilot.state.inside).filter(([k, v]) => k !== USDC_BASE.toLowerCase() && v > 0n).length : 0;
  const gs = guardStatus(guard.state);

  return (
    <div style={{ display: "grid", gap: 16, marginBottom: 16 }}>
      <div className="card pad">
        <div className="eyebrow">{readOnly ? "In this wallet" : "In your wallet"}</div>
        <div className="disp num" style={{ fontSize: "clamp(28px, 8vw, 36px)", margin: "8px 0 12px" }}>
          {usd(stockTotal + wallet.usdc)}
        </div>
        {wallet.rows.length === 0 && <p className="muted" style={{ margin: "0 0 10px" }}>No stocks in this wallet yet.</p>}
        {wallet.rows.map(({ s, amount, value }) => {
          const b = basketFor(s.symbol);
          return (
            <div key={s.symbol} style={row}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.symbol}</div>
                <div className="muted num" style={{ fontSize: 13 }}>
                  {amount.toLocaleString("en-US", { maximumSignificantDigits: 4 })} · {s.nav ? usd(value) : "price unavailable"}
                </div>
              </div>
              {!readOnly && (
              <div style={{ display: "flex", gap: 6, flex: "none" }}>
                {b && (
                  <a href={`/baskets?basket=${b.id}&mode=sell&symbol=${s.symbol}#desk`} className="btn btn-sm btn-blue">
                    Sell to USDC
                  </a>
                )}
                <Link href="/borrow" className="btn btn-sm btn-ghost">
                  Borrow
                </Link>
              </div>
              )}
            </div>
          );
        })}
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>USDC</div>
            <div className="muted num" style={{ fontSize: 13 }}>{usd(wallet.usdc)}</div>
          </div>
          <div style={{ display: "flex", gap: 6, flex: "none" }}>
            {wallet.usdc > 0 && !readOnly && (
              <button className="btn btn-sm btn-blue" onClick={() => setSendOpen((o) => !o)} aria-expanded={sendOpen}>
                Offramp
              </button>
            )}
            <Link href="/baskets" className="btn btn-sm btn-ghost">
              Buy stocks
            </Link>
          </div>
        </div>
        {sendOpen && <SendUsdc balance={wallet.usdc} onDone={() => setTick((t) => t + 1)} />}
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>ETH for gas</div>
            <div className="muted num" style={{ fontSize: 13 }}>{Number(formatUnits(wallet.eth, 18)).toFixed(5)} ETH</div>
          </div>
        </div>
        {wallet.eth === 0n && (
          <p className="soft" style={{ fontSize: 13, margin: "8px 0 0", padding: 12, borderRadius: 12 }}>
            This wallet has no ETH on Base. Wallets without sponsored gas need a little ETH to send any transaction, selling included.
          </p>
        )}
      </div>
      <VaultCard stocks={stocks} address={address} walletClient={walletClient} readOnly={readOnly} onChange={() => setTick((t) => t + 1)} />

      <div className="card pad">
        <p style={h}>Parked funds</p>
        <p className="muted" style={{ fontSize: 13, margin: "0 0 4px" }}>Money you put to work. Each one can be withdrawn back to your wallet.</p>
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>Earn (USDC lent on Aave)</div>
            <div className="muted num" style={{ fontSize: 13 }}>{earn.state ? usd(earnUsd) : "…"}</div>
          </div>
          <Link href="/earn" className="btn btn-sm btn-ghost">
            {earnUsd > 0 ? "Withdraw" : "Open"}
          </Link>
        </div>
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>Loan Guard reserve</div>
            <div className="muted num" style={{ fontSize: 13 }}>{guard.deployed ? (guard.state ? usd(reserveUsd) : "…") : "Not available"}</div>
          </div>
          <Link href="/borrow#guard" className="btn btn-sm btn-ghost">
            {reserveUsd > 0 ? "Withdraw" : "Open"}
          </Link>
        </div>
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>AutoPilot</div>
            <div className="muted num" style={{ fontSize: 13 }}>
              {pilot.deployed ? (pilot.state ? `${usd(pilotUsdc)} USDC${pilotStocks ? ` + ${pilotStocks} stock${pilotStocks > 1 ? "s" : ""}` : ""}` : "…") : "Not available"}
            </div>
          </div>
          <a href="/baskets?mode=autopilot#desk" className="btn btn-sm btn-ghost">
            {pilotUsdc > 0 || pilotStocks > 0 ? "Withdraw" : "Open"}
          </a>
        </div>
        <div style={row}>
          <div>
            <div style={{ fontWeight: 600 }}>Community vaults</div>
            <div className="muted" style={{ fontSize: 13 }}>Held by each community, shown on its page</div>
          </div>
          <Link href="/communities" className="btn btn-sm btn-ghost">
            Open
          </Link>
        </div>
      </div>

      <div className="card pad">
        <p style={h}>Automations on your wallet</p>
        <p className="muted" style={{ fontSize: 13, margin: "0 0 4px" }}>
          What can act for you, and where to switch it off. Each one only does what your onchain rules allow.
        </p>
        <div style={row}>
          <span>Loan Guard</span>
          <Link href="/borrow#guard">{!guard.deployed ? "Not available" : guard.state ? GUARD_STATUS_LABEL[gs] : "…"}</Link>
        </div>
        <div style={row}>
          <span>Weekend Stop</span>
          <Link href="/borrow#guard">{!stop.deployed ? "Not available" : stop.state ? (stop.state.on ? "On · manage" : "Off") : "…"}</Link>
        </div>
        <div style={row}>
          <span>AutoPilot</span>
          <a href="/baskets?mode=autopilot#desk">{!pilot.deployed ? "Not available" : pilot.state ? (pilot.state.pilot.on ? "On · manage" : "Off") : "…"}</a>
        </div>
        <div style={row}>
          <span>Spend Agent</span>
          <Link href="/agent">Manage</Link>
        </div>
      </div>
    </div>
  );
}
