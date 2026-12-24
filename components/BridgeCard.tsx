"use client";
/**
 * Bridge to Base: You send, You receive, the full cost and one button. The form is always there, with or without funds.
 * Pieces and look come from components/AssetPanel.tsx, shared with Swap.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatUnits, getAddress, isAddressEqual, parseUnits, type Address } from "viem";
import { useAccount } from "wagmi";
import { AssetArrow, AssetButton, AssetLines, AssetLogo, AssetPanel, AssetRow, AssetSheet, inputAmount } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import Icon from "@/components/Icon";
import Success, { SuccessCheck } from "@/components/Success";
import { useBridge, type Payer } from "@/hooks/useBridge";
import { BRIDGE_CHAINS, RECEIVE_DECIMALS, bridgeChain, nativeOf, type BridgeAsk, type BridgeBalance, type BridgeBalances, type Receive } from "@/lib/bridge";
import { askBalances, useOtherWallets, type OtherWallet } from "@/lib/bridgeClient";
import { usd } from "@/lib/format";
import { privyFund } from "@/lib/privyBus";
import { publicClient } from "@/lib/publicClient";
import { isUserRejection } from "@/lib/walletCaps";

/** Less ETH than this on Base won't pay for a handful of trades. */
const LOW_ETH = 20_000_000_000_000n; // 0.00002
/** The network's own coin left behind by Max, in dollars, so the network fee can still be paid. */
const KEEP_USD: Record<number, number> = { 1: 2 };

const same = (a: { chainId: number; address: Address }, b: { chainId: number; address: Address }) => a.chainId === b.chainId && isAddressEqual(a.address, b.address);
const nice = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 2 : n >= 1 ? 4 : 6 });
const time = (s: number) => (s < 60 ? "Under a minute" : `About ${Math.ceil(s / 60)} min`);

/** What every wallet can pick: the network's coin and its stablecoins. */
const LISTED: BridgeBalance[] = BRIDGE_CHAINS.flatMap((x) => [
  ...x.tokens.map((t) => ({ chainId: x.id, symbol: t.symbol, address: t.address, decimals: t.decimals, amount: "0", usd: 0 })),
  { chainId: x.id, symbol: x.coin, address: nativeOf(x), decimals: 18, amount: "0", usd: 0 },
]);
const START = LISTED.find((t) => t.chainId === 1 && t.symbol === "USDC") ?? LISTED[0];

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

const TokenLogo = ({ t, size }: { t: BridgeBalance; size?: number }) => {
  const x = bridgeChain(t.chainId);
  return <AssetLogo symbol={t.symbol} logo={t.logo ?? (x && isAddressEqual(t.address, nativeOf(x)) ? x.logo : undefined)} network={x?.logo} size={size} />;
};

function TokenSheet({ held, now, onPick, onClose }: { held: BridgeBalance[]; now: BridgeBalance; onPick: (t: BridgeBalance) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [net, setNet] = useState<number>();
  const find = q.trim().toLowerCase();
  const all = [...held, ...LISTED.filter((t) => !held.some((h) => same(h, t)))];
  const list = all.filter((t) => (!net || t.chainId === net) && (!find || t.symbol.toLowerCase().includes(find) || bridgeChain(t.chainId)?.name.toLowerCase().includes(find) || t.address.toLowerCase() === find));
  return (
    <AssetSheet title="Select a token" onClose={onClose}>
      <input className="input" style={{ marginTop: 0, flex: "none" }} placeholder="Search token or network" aria-label="Search token or network" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="ax-nets" role="group" aria-label="Network">
        <button type="button" className={net ? "" : "on"} aria-pressed={!net} onClick={() => setNet(undefined)}>
          All networks
        </button>
        {BRIDGE_CHAINS.map((x) => (
          <button key={x.id} type="button" className={net === x.id ? "on" : ""} aria-pressed={net === x.id} onClick={() => setNet(x.id)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={x.logo} alt="" width={20} height={20} loading="lazy" />
            {x.name}
          </button>
        ))}
      </div>
      <div className="ax-list">
        {list.map((t) => {
          const n = Number(formatUnits(BigInt(t.amount), t.decimals));
          return <AssetRow key={`${t.chainId}:${t.address}`} logo={<TokenLogo t={t} size={36} />} title={t.symbol} sub={bridgeChain(t.chainId)?.name} right={n ? usd(t.usd) : undefined} rightSub={n ? nice(n) : undefined} on={same(t, now)} onClick={() => onPick(t)} />;
        })}
        {!list.length && <p className="ax-note">No match</p>}
      </div>
    </AssetSheet>
  );
}

export default function BridgeCard({ geoBlocked }: { geoBlocked: boolean }) {
  const { address, connector } = useAccount();
  // Email wallets live on Base only. Another wallet in this browser pays instead.
  const embedded = !!connector?.id.startsWith("io.privy.wallet");
  const others = useOtherWallets();
  const [other, setOther] = useState<Payer & { name: string }>();
  const [otherError, setOtherError] = useState<string>();
  const payer = embedded ? other?.address : address;
  const { status, step, error, quote, pending, received, getQuote, send, reset, clear } = useBridge(address, embedded ? other : undefined);
  const [bal, setBal] = useState<BridgeBalances | null>();
  const [baseEth, setBaseEth] = useState<bigint>();
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<BridgeBalance>();
  const [amount, setAmount] = useState("");
  const [receive, setReceive] = useState<Receive>("USDC");
  const [sheet, setSheet] = useState<"token" | "receive" | "payer">();

  useEffect(() => {
    setBal(undefined);
    setPicked(undefined);
    if (!payer || geoBlocked) return;
    let live = true;
    askBalances(payer).then(
      (b) => live && setBal(b),
      () => live && setBal(null),
    );
    return () => {
      live = false;
    };
  }, [payer, geoBlocked, tick]);

  useEffect(() => {
    setOther(undefined);
    setBaseEth(undefined);
    if (address) publicClient.getBalance({ address }).then(setBaseEth, () => {});
  }, [address]);

  const held = bal?.items ?? [];
  const from = held.find((b) => picked && same(b, picked)) ?? picked ?? held[0] ?? START;
  const chain = bridgeChain(from.chainId);
  const native = !!chain && isAddressEqual(from.address, nativeOf(chain));
  const have = BigInt(from.amount);
  let want = 0n;
  try {
    want = parseUnits(amount || "0", from.decimals);
  } catch {}

  // The price follows what is typed. Before a wallet is connected there is nothing to price for.
  const ask = useMemo<BridgeAsk | undefined>(
    () => (payer && address && want > 0n ? { payer, account: address, chainId: from.chainId, token: from.address, amount: want.toString(), receive } : undefined),
    [payer, address, from.chainId, from.address, want, receive],
  );
  const asked = useDebounced(ask, 500);
  const form = status !== "sending" && status !== "waiting" && status !== "success";
  useEffect(() => {
    if (!form) return;
    if (asked) void getQuote(asked);
    else clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, getQuote, clear]);

  if (geoBlocked) return <GeoBlocked what="The bridge" note="You can still view your portfolio." />;

  const fresh = quote && ask && quote.amount === ask.amount && quote.token === ask.token && quote.chainId === ask.chainId && quote.receive === ask.receive && quote.payer === ask.payer ? quote : undefined;
  const pricing = !!ask && !fresh && !error;
  const sending = status === "sending";
  const out = (v: string) => Number(formatUnits(BigInt(v), RECEIVE_DECIMALS[receive])).toLocaleString("en-US", receive === "USDC" ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 6 });
  const known = bal !== undefined && bal !== null;
  const short = known && want > have;
  const noGas = known && have > 0n && !native && !bal.gas.includes(from.chainId);
  const lowEth = baseEth !== undefined && baseEth < LOW_ETH && receive === "USDC" && !!fresh;

  const max = () => {
    const share = native && from.usd > 0 ? Math.min(1, (KEEP_USD[from.chainId] ?? 0.3) / from.usd) : 0;
    setAmount(inputAmount(have - (have * BigInt(Math.ceil(share * 1e6))) / 1_000_000n, from.decimals));
  };
  const again = () => {
    reset();
    setAmount("");
    setTick((t) => t + 1);
  };
  const choose = async (w: OtherWallet) => {
    setOtherError(undefined);
    try {
      const [a] = (await w.provider.request({ method: "eth_requestAccounts" })) as Address[];
      if (a) setOther({ address: getAddress(a), provider: w.provider, name: w.name });
      setSheet(undefined);
    } catch (e) {
      if (!isUserRejection(e)) setOtherError(`${w.name} didn't answer. Unlock it and try again.`);
    }
  };

  if (address && status === "waiting" && pending) {
    const x = bridgeChain(pending.chainId)!;
    return (
      <section className="card pad" aria-label="Bridge to Base">
        <ol className="ax-steps" role="status">
          <li>
            <AssetLogo symbol={x.name} logo={x.logo} />
            <span className="ax-name">
              <b>Sent on {x.name}</b>
              <a style={{ fontSize: 13 }} href={`${x.explorer}/tx/${pending.tx}`} target="_blank" rel="noopener noreferrer">
                View transaction
              </a>
            </span>
            <span className="ax-state">
              <SuccessCheck size={22} />
            </span>
          </li>
          <li>
            <span className="ax-logo" style={{ width: 32, height: 32 }}>
              <Icon name="net-base" size={32} />
            </span>
            <span className="ax-name">
              <b>Arriving on Base</b>
              <small>You can leave this page</small>
            </span>
            <span className="ax-state">Pending</span>
          </li>
        </ol>
        <button type="button" className="btn btn-ghost ax-cta" onClick={again}>
          New bridge
        </button>
      </section>
    );
  }
  if (address && status === "success")
    return (
      <section className="card pad" aria-label="Bridge to Base">
        <Success kind="bridge" line={received?.amount && received.symbol ? `${nice(Number(received.amount))} ${received.symbol}` : undefined} />
        <Link href="/baskets" className="btn btn-blue ax-cta">
          Buy stocks
        </Link>
        <button type="button" className="btn btn-ghost ax-cta" style={{ marginTop: 8 }} onClick={again}>
          New bridge
        </button>
      </section>
    );

  let cta: React.ReactNode;
  if (!address) cta = <div style={{ marginTop: 18 }}><ConnectPrompt text="Connect your wallet to bridge." /></div>;
  else if (!payer)
    cta = (
      <button type="button" className="btn btn-blue ax-cta" onClick={() => setSheet("payer")}>
        Choose a wallet to pay from
      </button>
    );
  else
    cta = (
      <button type="button" className="btn btn-blue ax-cta" disabled={!fresh || short || sending} aria-busy={sending || pricing || undefined} onClick={() => void send()}>
        {sending ? (step ?? "Confirm in your wallet") : !want ? "Enter an amount" : short ? `Not enough ${from.symbol}` : pricing ? "Getting a price…" : "Bridge to Base"}
      </button>
    );

  return (
    <section className="card pad" aria-label="Bridge to Base">
      {embedded && other && (
        <div className="ax-row ax-top" style={{ marginBottom: 12 }}>
          <span>Paying from {other.name}</span>
          <button type="button" className="linkish" disabled={sending} onClick={() => setSheet("payer")}>
            Change
          </button>
        </div>
      )}
      <AssetPanel
        label="You send"
        value={amount}
        onChange={setAmount}
        disabled={sending}
        foot={fresh ? usd(fresh.inUsd) : undefined}
        right={
          payer && (
            <>
              Balance {known ? nice(Number(formatUnits(have, from.decimals))) : bal === null ? "–" : "…"}{" "}
              {have > 0n && (
                <button type="button" className="linkish" onClick={max} disabled={sending}>
                  Max
                </button>
              )}
            </>
          )
        }
      >
        <AssetButton symbol={from.symbol} sub={chain?.name ?? ""} logo={from.logo ?? (native ? chain?.logo : undefined)} network={chain?.logo} disabled={sending} onClick={() => setSheet("token")} />
      </AssetPanel>
      <AssetArrow />
      <AssetPanel label="You receive" value={fresh ? out(fresh.toAmount) : ""} pending={pricing} foot={fresh ? usd(fresh.outUsd) : undefined}>
        <AssetButton symbol={receive} sub="Base" network="/networks/base.svg" disabled={sending} onClick={() => setSheet("receive")} />
      </AssetPanel>
      {fresh && (
        <AssetLines
          rows={[
            ["Minimum received", `${out(fresh.toAmountMin)} ${receive}`],
            ["Bridge fee", usd(Math.max(0, fresh.inUsd - fresh.outUsd))],
            ["Network fee", fresh.gasUsd < 0.01 ? "Under $0.01" : `About ${usd(fresh.gasUsd)}`],
            ["Estimated time", time(fresh.seconds)],
          ]}
        />
      )}
      {noGas && (
        <p className="ax-note">
          You need a little {chain?.coin} on {chain?.name} for the network fee.
        </p>
      )}
      {lowEth && (
        <p className="ax-note">
          You have no ETH on Base for gas.{" "}
          <button type="button" className="linkish" disabled={sending} onClick={() => setReceive("ETH")}>
            Receive ETH
          </button>
        </p>
      )}
      {cta}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}

      {sheet === "token" && (
        <TokenSheet
          held={held}
          now={from}
          onClose={() => setSheet(undefined)}
          onPick={(t) => {
            setPicked(t);
            if (!same(t, from)) setAmount("");
            setSheet(undefined);
          }}
        />
      )}
      {sheet === "receive" && (
        <AssetSheet title="Receive on Base" onClose={() => setSheet(undefined)}>
          <div className="ax-list" style={{ height: "auto" }}>
            {(["USDC", "ETH"] as const).map((r) => (
              <AssetRow
                key={r}
                logo={<AssetLogo symbol={r} network="/networks/base.svg" size={36} />}
                title={r}
                sub={r === "USDC" ? "To buy stocks" : "To pay gas on Base"}
                on={receive === r}
                onClick={() => {
                  setReceive(r);
                  setSheet(undefined);
                }}
              />
            ))}
          </div>
        </AssetSheet>
      )}
      {sheet === "payer" && address && (
        <AssetSheet title="Pay from" onClose={() => setSheet(undefined)}>
          <div className="ax-list" style={{ height: "auto" }}>
            {others.map((w) => (
              <AssetRow key={w.id} logo={<AssetLogo symbol={w.name} logo={w.icon} size={36} />} title={w.name} sub="Wallet in this browser" on={other?.name === w.name} onClick={() => void choose(w)} />
            ))}
            <AssetRow
              logo={
                <span className="logo" style={{ width: 36, height: 36 }}>
                  <Icon name="ph-wallet" size={20} />
                </span>
              }
              title="Card, exchange or phone wallet"
              sub="Adds USDC on Base"
              onClick={() => {
                setSheet(undefined);
                privyFund({ address, amount: "25" });
              }}
            />
          </div>
          {otherError && (
            <p className="err" role="alert">
              {otherError}
            </p>
          )}
        </AssetSheet>
      )}
    </section>
  );
}
