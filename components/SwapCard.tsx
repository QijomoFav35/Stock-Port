"use client";
/**
 * Swap ETH and USDC on Base, and add funds from a card, an exchange or another wallet (Privy).
 * Everything happens on Stock Port: the wallet signs, nothing leaves the page.
 */
import { useEffect, useState } from "react";
import {
  erc20Abi,
  formatEther,
  formatUnits,
  parseEther,
  parseUnits,
} from "viem";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import { useTokenSwap, type SwapFrom } from "@/hooks/useTokenSwap";
import { publicClient } from "@/lib/publicClient";
import { USDC_BASE } from "@/lib/constants";
import { basescanTx } from "@/lib/txGuard";
import { privyFund } from "@/lib/privyBus";

/** Left in the wallet when swapping all ETH, so the next tx can still pay gas. */
const GAS_RESERVE = parseEther("0.0003");

const fmt = (n: number, d: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: d });

export default function SwapCard({ geoBlocked }: { geoBlocked: boolean }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { status, step, error, quote, hashes, getQuote, swap, cancel } =
    useTokenSwap(walletClient, address);
  const [from, setFrom] = useState<SwapFrom>("ETH");
  const [amount, setAmount] = useState("");
  const [bal, setBal] = useState<{ eth: bigint; usdc: bigint }>();
  const to: SwapFrom = from === "ETH" ? "USDC" : "ETH";

  useEffect(() => {
    if (!address) return setBal(undefined);
    let live = true;
    Promise.all([
      publicClient.getBalance({ address }),
      publicClient.readContract({
        address: USDC_BASE,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [address],
      }),
    ])
      .then(([eth, usdc]) => live && setBal({ eth, usdc }))
      .catch(() => live && setBal(undefined));
    return () => {
      live = false;
    };
  }, [address, status === "success"]); // eslint-disable-line react-hooks/exhaustive-deps

  const parse = (): bigint | undefined => {
    try {
      const v =
        from === "ETH"
          ? parseEther(amount || "0")
          : parseUnits(amount || "0", 6);
      return v > 0n ? v : undefined;
    } catch {
      return undefined;
    }
  };
  const want = parse();
  const have = bal ? (from === "ETH" ? bal.eth : bal.usdc) : undefined;
  const tooMuch = want !== undefined && have !== undefined && want > have;
  const busy =
    status === "quoting" || status === "confirming" || status === "pending";
  const max = () => {
    if (!bal) return;
    if (from === "ETH")
      setAmount(
        bal.eth > GAS_RESERVE ? formatEther(bal.eth - GAS_RESERVE) : "0",
      );
    else setAmount(formatUnits(bal.usdc, 6));
  };
  const flip = () => {
    cancel();
    setAmount("");
    setFrom(to);
  };
  const out = (raw: string) =>
    to === "USDC"
      ? fmt(Number(formatUnits(BigInt(raw), 6)), 2)
      : fmt(Number(formatEther(BigInt(raw))), 6);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {geoBlocked ? (
        <GeoBlocked
          what="Swapping"
          note="You can still add funds to your wallet below."
        />
      ) : (
        <section className="card pad">
          <div className="disp card-title" style={{ marginTop: 0 }}>
            Swap on Base
          </div>
          <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
            Turn ETH into USDC to buy stocks, or USDC into ETH for gas.
          </p>

          {!address ? (
            <div style={{ marginTop: 16 }}>
              <ConnectPrompt text="Connect your wallet to swap." />
            </div>
          ) : (
            <>
              <label style={{ display: "block", marginTop: 18 }}>
                <span
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 13,
                    color: "var(--g60)",
                  }}
                >
                  <span>You pay ({from})</span>
                  <span>
                    Balance{" "}
                    {have === undefined
                      ? "…"
                      : from === "ETH"
                        ? fmt(Number(formatEther(have)), 6)
                        : fmt(Number(formatUnits(have, 6)), 2)}{" "}
                    <button
                      type="button"
                      className="linkish"
                      onClick={max}
                      disabled={busy || !bal}
                    >
                      Max
                    </button>
                  </span>
                </span>
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  disabled={busy || status === "review"}
                  onChange={(e) =>
                    setAmount(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  aria-label={`Amount in ${from}`}
                  style={{
                    width: "100%",
                    marginTop: 6,
                    height: 52,
                    fontSize: 20,
                    padding: "0 14px",
                    borderRadius: 12,
                    border: "1px solid var(--line)",
                  }}
                />
              </label>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  margin: "10px 0",
                }}
              >
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={flip}
                  disabled={busy}
                  aria-label="Switch direction"
                >
                  {from} → {to} ⇅
                </button>
              </div>

              {status === "review" && quote ? (
                <div style={{ display: "grid", gap: 8, fontSize: 15 }}>
                  <div
                    style={{ display: "flex", justifyContent: "space-between" }}
                  >
                    <span className="muted">You get about</span>
                    <span className="num">
                      {out(quote.buyAmount)} {to}
                    </span>
                  </div>
                  <div
                    style={{ display: "flex", justifyContent: "space-between" }}
                  >
                    <span className="muted">At least</span>
                    <span className="num">
                      {out(quote.minBuyAmount)} {to}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
                    <button
                      className="btn btn-blue"
                      style={{ flex: 1, height: 52 }}
                      onClick={() => void swap()}
                    >
                      Swap
                    </button>
                    <button
                      className="btn btn-ghost"
                      style={{ height: 52 }}
                      onClick={cancel}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="btn btn-blue"
                  style={{ width: "100%", height: 52 }}
                  aria-busy={busy || undefined}
                  disabled={!want || tooMuch || busy}
                  onClick={() => want && void getQuote(from, want)}
                >
                  {busy
                    ? (step ?? "Getting a price…")
                    : tooMuch
                      ? `Not enough ${from}`
                      : "Get a price"}
                </button>
              )}
              {busy && status !== "quoting" && step && (
                <p
                  className="muted"
                  style={{ fontSize: 13, textAlign: "center", marginTop: 8 }}
                >
                  {step}
                </p>
              )}
              {status === "success" && (
                <p style={{ fontSize: 14, marginTop: 10 }}>
                  Done.{" "}
                  {hashes.map((h) => (
                    <a
                      key={h}
                      href={basescanTx(h)}
                      target="_blank"
                      rel="noreferrer"
                      style={{ marginRight: 8 }}
                    >
                      View on Basescan
                    </a>
                  ))}
                </p>
              )}
              {error && (
                <p className="err" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </section>
      )}

      <section className="card pad">
        <div className="disp card-title" style={{ marginTop: 0 }}>
          Add funds
        </div>
        <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
          Pay with a card, move USDC from an exchange, or send it from another
          wallet. It lands in your own wallet on Base.
        </p>
        {address ? (
          <button
            className="btn btn-blue"
            style={{ marginTop: 14, height: 48 }}
            onClick={() => privyFund({ address, amount: "25" })}
          >
            Add USDC
          </button>
        ) : (
          <div style={{ marginTop: 14 }}>
            <ConnectPrompt text="Connect your wallet to add funds." />
          </div>
        )}
      </section>
    </div>
  );
}
