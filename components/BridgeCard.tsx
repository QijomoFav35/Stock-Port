"use client";
/**
 * Bridge to Base: shows what the wallet holds on other networks, then moves it in one go. Never leaves Stock Port.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatUnits, isAddressEqual, parseUnits, zeroAddress } from "viem";
import { useAccount } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import Success from "@/components/Success";
import { useBridge } from "@/hooks/useBridge";
import { BRIDGE_CHAINS, RECEIVE_DECIMALS, bridgeChain, type BridgeBalance, type BridgeBalances, type Receive } from "@/lib/bridge";
import { usd } from "@/lib/format";
import { privyFund } from "@/lib/privyBus";

/** Less ETH than this on Base won't pay for a handful of trades. */
const LOW_ETH = 20_000_000_000_000n; // 0.00002

const fmt = (n: number, d: number) => n.toLocaleString("en-US", { maximumFractionDigits: d });
const keyOf = (b: BridgeBalance) => `${b.chainId}:${b.address}`;
const decimalsOf = (b: BridgeBalance) => bridgeChain(b.chainId)?.tokens.find((t) => isAddressEqual(t.address, b.address))?.decimals ?? 18;
const time = (s: number) => (s < 60 ? "Under a minute" : `About ${Math.ceil(s / 60)} min`);

export default function BridgeCard({ geoBlocked }: { geoBlocked: boolean }) {
  const { address, connector } = useAccount();
  const { status, step, error, quote, pending, received, getQuote, send, reset } = useBridge(address);
  const [bal, setBal] = useState<BridgeBalances | null>();
  const [tick, setTick] = useState(0);
  const [pick, setPick] = useState<string>();
  const [amount, setAmount] = useState("");
  const [receive, setReceive] = useState<Receive>("USDC");
  // Email wallets live on Base only. They are filled from another wallet instead.
  const embedded = !!connector?.id.startsWith("io.privy.wallet");

  useEffect(() => {
    setBal(undefined);
    setPick(undefined);
    setAmount("");
    if (!address || embedded || geoBlocked) return;
    let live = true;
    fetch(`/api/bridge/balances?address=${address}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b: BridgeBalances) => live && setBal(b))
      .catch(() => live && setBal(null));
    return () => {
      live = false;
    };
  }, [address, embedded, geoBlocked, tick]);

  if (geoBlocked) return <GeoBlocked what="The bridge" note="You can still view your portfolio." />;

  const items = bal?.items ?? [];
  const from = items.find((b) => keyOf(b) === pick) ?? items[0];
  const chain = from && bridgeChain(from.chainId);
  const dec = from ? decimalsOf(from) : 18;
  const native = !!from && isAddressEqual(from.address, zeroAddress);
  const coin = chain?.chain.nativeCurrency.symbol;
  const have = from ? BigInt(from.amount) : 0n;
  let want: bigint | undefined;
  try {
    want = amount ? parseUnits(amount, dec) : undefined;
  } catch {}
  const tooMuch = want !== undefined && want > have;
  const noGas = !!from && !native && BigInt(bal?.gas[from.chainId] ?? "0") === 0n;
  const lowEth = bal?.baseEth != null && BigInt(bal.baseEth) < LOW_ETH;
  const busy = status === "quoting" || status === "sending";
  const locked = busy || status === "review";
  const max = () => {
    const keep = native && chain ? parseUnits(String(chain.keep), 18) : 0n;
    setAmount(have > keep ? formatUnits(have - keep, dec) : "0");
  };
  const again = () => {
    reset();
    setTick((t) => t + 1);
  };
  const line = (label: string, value: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
      <span className="muted">{label}</span>
      <span className="num">{value}</span>
    </div>
  );

  let body: React.ReactNode;
  if (!address) body = <ConnectPrompt text="Connect your wallet to bridge." />;
  else if (embedded)
    body = (
      <>
        <p className="muted" style={{ margin: "0 0 14px", fontSize: 14 }}>
          Your email wallet is on Base. Add USDC from another wallet, an exchange or a card.
        </p>
        <button className="btn btn-blue" style={{ width: "100%", height: 52 }} onClick={() => privyFund({ address, amount: "25" })}>
          Add USDC
        </button>
      </>
    );
  else if (status === "waiting" && pending) {
    const x = bridgeChain(pending.chainId)!;
    body = (
      <div role="status">
        <p style={{ margin: 0, fontWeight: 600 }}>On its way to Base</p>
        <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
          Sent from {x.name}. You can leave this page.
        </p>
        <a style={{ display: "inline-block", marginTop: 10, fontSize: 14 }} href={`${x.chain.blockExplorers?.default.url}/tx/${pending.tx}`} target="_blank" rel="noopener noreferrer">
          View transaction
        </a>{" "}
        <button type="button" className="linkish" style={{ marginLeft: 12, fontSize: 14 }} onClick={again}>
          Bridge more
        </button>
      </div>
    );
  } else if (status === "success")
    body = (
      <>
        <Success kind="bridge" line={received?.amount && received.symbol ? `${fmt(Number(received.amount), received.symbol === "USDC" ? 2 : 6)} ${received.symbol}` : undefined} />
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <Link href="/baskets" className="btn btn-blue" style={{ flex: 1, height: 48 }}>
            Buy stocks
          </Link>
          <button className="btn btn-ghost" style={{ height: 48 }} onClick={again}>
            Bridge more
          </button>
        </div>
      </>
    );
  else if (bal === undefined) body = <p className="muted" style={{ margin: 0, fontSize: 14 }}>Looking for your funds…</p>;
  else if (!from)
    body = (
      <>
        <p style={{ margin: 0, fontWeight: 600 }}>{bal === null ? "Couldn't read your balances" : "Nothing to bridge yet"}</p>
        <p className="muted" style={{ margin: "6px 0 14px", fontSize: 14 }}>
          {bal?.missing.length ? `${bal.missing.join(", ")} didn't answer. ` : ""}
          We look for USDC, USDT and native coins on {BRIDGE_CHAINS.map((x) => x.name).join(", ")}.
        </p>
        <button className="btn btn-ghost" style={{ height: 48 }} onClick={() => setTick((t) => t + 1)}>
          Check again
        </button>
      </>
    );
  else
    body = (
      <>
        <label style={{ display: "block" }}>
          <span style={{ fontSize: 13, color: "var(--g60)" }}>From</span>
          <select
            className="input"
            value={keyOf(from)}
            disabled={locked}
            onChange={(e) => {
              setPick(e.target.value);
              setAmount("");
              reset();
            }}
          >
            {items.map((b) => (
              <option key={keyOf(b)} value={keyOf(b)}>
                {b.symbol} on {bridgeChain(b.chainId)?.name} · {usd(b.usd)}
              </option>
            ))}
          </select>
        </label>
        {!!bal?.missing.length && (
          <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
            {bal.missing.join(", ")} didn&apos;t answer.{" "}
            <button type="button" className="linkish" disabled={locked} onClick={() => setTick((t) => t + 1)}>
              Check again
            </button>
          </p>
        )}
        <label style={{ display: "block", marginTop: 16 }}>
          <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--g60)" }}>
            <span>Amount ({from.symbol})</span>
            <span>
              Balance {fmt(Number(formatUnits(have, dec)), native ? 6 : 2)}{" "}
              <button type="button" className="linkish" onClick={max} disabled={locked}>
                Max
              </button>
            </span>
          </span>
          <input
            inputMode="decimal"
            className="input num"
            style={{ fontSize: 20 }}
            placeholder="0.00"
            value={amount}
            disabled={locked}
            aria-label={`Amount in ${from.symbol}`}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^0-9.]/g, ""));
              if (error) reset();
            }}
          />
        </label>
        <div style={{ marginTop: 16, fontSize: 13, color: "var(--g60)" }}>Get on Base</div>
        <div role="group" aria-label="Get on Base" style={{ display: "flex", gap: 8, marginTop: 6 }}>
          {(["USDC", "ETH"] as const).map((r) => (
            <button key={r} type="button" className={`amt ${receive === r ? "on" : ""}`} aria-pressed={receive === r} disabled={locked} onClick={() => setReceive(r)}>
              {r}
            </button>
          ))}
        </div>
        {lowEth && receive === "USDC" && (
          <p className="muted" style={{ margin: "8px 0 0", fontSize: 13 }}>
            You have no ETH on Base for gas. Bridge about $1 as ETH too.
          </p>
        )}
        {noGas && (
          <p className="err" style={{ marginTop: 10 }}>
            You need a little {coin} on {chain?.name} for the network fee.
          </p>
        )}

        {status === "review" && quote ? (
          <div style={{ display: "grid", gap: 8, fontSize: 15, marginTop: 18 }}>
            {line("You get about", `${fmt(Number(formatUnits(BigInt(quote.toAmount), RECEIVE_DECIMALS[quote.receive])), quote.receive === "USDC" ? 2 : 6)} ${quote.receive}`)}
            {line("At least", `${fmt(Number(formatUnits(BigInt(quote.toAmountMin), RECEIVE_DECIMALS[quote.receive])), quote.receive === "USDC" ? 2 : 6)} ${quote.receive}`)}
            {line("Bridge cost", usd(Math.max(0, quote.inUsd - quote.outUsd)))}
            {line(`Gas on ${chain?.name}`, quote.gasUsd < 0.01 ? "Under $0.01" : `About ${usd(quote.gasUsd)}`)}
            {line("Time", time(quote.seconds))}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              <button className="btn btn-blue" style={{ flex: 1, height: 52 }} onClick={() => void send()}>
                Bridge to Base
              </button>
              <button className="btn btn-ghost" style={{ height: 52 }} onClick={reset}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            className="btn btn-blue"
            style={{ width: "100%", height: 52, marginTop: 18 }}
            aria-busy={busy || undefined}
            disabled={!want || tooMuch || busy}
            onClick={() => want && void getQuote({ chainId: from.chainId, token: from.address, amount: want.toString(), receive })}
          >
            {status === "sending" ? (step ?? "Confirm in your wallet") : status === "quoting" ? "Getting a price…" : tooMuch ? `Not enough ${from.symbol}` : "Get a price"}
          </button>
        )}
      </>
    );

  return (
    <section className="card pad" aria-label="Bridge to Base">
      {body}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
