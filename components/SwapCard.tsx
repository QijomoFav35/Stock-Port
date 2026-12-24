"use client";
/**
 * Swap ETH and USDC on Base, and add funds from a card, an exchange, another wallet (Privy) or another network (Bridge).
 * Pieces and look come from components/AssetPanel.tsx, shared with Bridge.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { erc20Abi, formatUnits, parseEther, parseUnits } from "viem";
import { useAccount, useWalletClient } from "wagmi";
import { AssetArrow, AssetButton, AssetLines, AssetPanel, inputAmount } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { useTokenSwap, type SwapFrom } from "@/hooks/useTokenSwap";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { usd } from "@/lib/format";
import { privyFund } from "@/lib/privyBus";
import Success from "@/components/Success";

/** Left in the wallet when swapping all ETH, so the next tx can still pay gas. */
const GAS_RESERVE = parseEther("0.0003");

const DEC: Record<SwapFrom, number> = { ETH: 18, USDC: 6 };
const show = (raw: bigint, t: SwapFrom) => Number(formatUnits(raw, DEC[t])).toLocaleString("en-US", { maximumFractionDigits: t === "USDC" ? 2 : 6 });

export default function SwapCard({ geoBlocked }: { geoBlocked: boolean }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { status, step, error, quote, getQuote, swap, cancel } = useTokenSwap(walletClient, address);
  const [from, setFrom] = useState<SwapFrom>("ETH");
  const [amount, setAmount] = useState("");
  const [bal, setBal] = useState<Record<SwapFrom, bigint>>();
  const to: SwapFrom = from === "ETH" ? "USDC" : "ETH";
  const done = status === "success";

  useEffect(() => {
    if (!address) return setBal(undefined);
    let live = true;
    Promise.all([publicClient.getBalance({ address }), publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] })])
      .then(([eth, usdc]) => live && setBal({ ETH: eth, USDC: usdc }))
      .catch(() => live && setBal(undefined));
    return () => {
      live = false;
    };
  }, [address, done]);

  let want = 0n;
  try {
    want = parseUnits(amount || "0", DEC[from]);
  } catch {}
  const have = bal?.[from];
  const short = have !== undefined && want > have;
  const sending = status === "confirming" || status === "pending";
  const fresh = quote && quote.from === from && quote.sellAmount === want.toString() ? quote : undefined;
  // One side is always USDC, so it tells what both are worth.
  const worth = fresh ? usd(Number(formatUnits(BigInt(from === "USDC" ? fresh.sellAmount : fresh.buyAmount), 6))) : undefined;
  const pricing = !!address && want > 0n && !short && !fresh && !error;

  // The price follows what is typed.
  useEffect(() => {
    if (!address || want <= 0n || short || geoBlocked) return;
    const t = setTimeout(() => void getQuote(from, want), 500);
    return () => clearTimeout(t);
  }, [address, from, want, short, geoBlocked, getQuote]);

  const edit = (v: string) => {
    if (error || quote) cancel();
    setAmount(v);
  };
  const flip = () => {
    cancel();
    setAmount("");
    setFrom(to);
  };
  const max = () => bal && setAmount(from === "ETH" ? (bal.ETH > GAS_RESERVE ? inputAmount(bal.ETH - GAS_RESERVE, 18) : "0") : inputAmount(bal.USDC, 6));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {geoBlocked ? (
        <GeoBlocked what="Swapping" note="You can still add funds to your wallet below." />
      ) : done ? (
        <section className="card pad" aria-label="Swap">
          <Success kind="swap" />
          <button
            type="button"
            className="btn btn-ghost ax-cta"
            onClick={() => {
              cancel();
              setAmount("");
            }}
          >
            New swap
          </button>
        </section>
      ) : (
        <section className="card pad" aria-label="Swap">
          <AssetPanel
            label="You pay"
            value={amount}
            onChange={edit}
            disabled={sending}
            foot={worth}
            right={
              address && (
                <>
                  Balance {have === undefined ? "…" : show(have, from)}{" "}
                  {!!have && (
                    <button type="button" className="linkish" onClick={max} disabled={sending}>
                      Max
                    </button>
                  )}
                </>
              )
            }
          >
            <AssetButton symbol={from} sub="Base" network="/networks/base.svg" />
          </AssetPanel>
          <AssetArrow onClick={flip} disabled={sending} />
          <AssetPanel label="You receive" value={fresh ? show(BigInt(fresh.buyAmount), to) : ""} pending={pricing} foot={worth}>
            <AssetButton symbol={to} sub="Base" network="/networks/base.svg" />
          </AssetPanel>
          {fresh && <AssetLines rows={[["Minimum received", `${show(BigInt(fresh.minBuyAmount), to)} ${to}`]]} />}
          {!address ? (
            <div style={{ marginTop: 18 }}>
              <ConnectPrompt text="Connect your wallet to swap." />
            </div>
          ) : (
            <button type="button" className="btn btn-blue ax-cta" aria-busy={sending || pricing || undefined} disabled={!fresh || short || sending} onClick={() => void swap()}>
              {sending ? (step ?? "Confirm in your wallet") : !want ? "Enter an amount" : short ? `Not enough ${from}` : pricing ? "Getting a price…" : "Swap"}
            </button>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      <section className="card pad">
        <div className="disp card-title" style={{ marginTop: 0 }}>
          Add funds
        </div>
        <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
          Pay with a card or from an exchange, or bring funds from another network. It lands in your own wallet on Base.
        </p>
        {address ? (
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button className="btn btn-blue" style={{ flex: 1 }} onClick={() => privyFund({ address, amount: "25" })}>
              Add USDC
            </button>
            <Link href="/dashboard/bridge" className="btn btn-ghost" style={{ flex: 1 }}>
              Bridge
            </Link>
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            <ConnectPrompt text="Connect your wallet to add funds." />
          </div>
        )}
      </section>
    </div>
  );
}
