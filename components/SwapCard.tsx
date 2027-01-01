"use client";
/**
 * Swap and Bridge in one card. Sell on top, Buy below, one button. Two tokens on Base is a swap (0x). Two different
 * networks is a bridge (LI.FI). Nobody has to know which: the tokens decide. Layout follows OpenSea's swap page and
 * Base's OnchainKit. Pieces come from components/AssetPanel.tsx. Solana pays from its own kind of wallet and only
 * goes to Base (hooks/useSolanaBridge.ts).
 */
import SignSteps from "@/components/SignSteps";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { erc20Abi, formatUnits, getAddress, isAddressEqual, parseEther, parseUnits, type Address } from "viem";
import { useAccount, useWalletClient } from "wagmi";
import { AssetArrow, AssetButton, AssetDetails, AssetLogo, AssetPanel, AssetQuick, AssetRow, AssetSheet, inputAmount } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import GeoBlocked from "@/components/GeoBlocked";
import Icon from "@/components/Icon";
import Success, { SuccessCheck } from "@/components/Success";
import { useBridge, type Payer } from "@/hooks/useBridge";
import { useSolanaBridge } from "@/hooks/useSolanaBridge";
import { useTokenSwap } from "@/hooks/useTokenSwap";
import { ALL_CHAINS, BASE_CHAIN, bridgeChain, nativeOf, type BridgeAsk, type BridgeBalance, type BridgeBalances } from "@/lib/bridge";
import { askBalances, useOtherWallets, type OtherWallet } from "@/lib/bridgeClient";
import { KEEP_SOL, SOLANA, getSolanaBalances, type SolanaAsk } from "@/lib/solana";
import { SOL_NATIVE } from "@/lib/solanaTx";
import { connectSolana, onSolanaChange, useSolanaWallets, type SolanaWallet } from "@/lib/solanaWallets";
import { USDC_BASE } from "@/lib/constants";
import { usd } from "@/lib/format";
import { HIGH_IMPACT, impactText, priceImpact } from "@/lib/priceImpact";
import { privyFund } from "@/lib/privyBus";
import { publicClient } from "@/lib/publicClient";
import { isUserRejection } from "@/lib/walletCaps";
import { useTr } from "@/components/LangProvider";

/** A Solana token has a Solana address, so addresses are only compared through `same`. */
type Token = Omit<BridgeBalance, "address"> & { address: string };
const evm = (t: Token) => t.address as Address;
const onSolana = (t: Token) => t.chainId === SOLANA.id;
/** Name, logo and explorer of any network, Solana included. */
const network = (id: number) => (id === SOLANA.id ? SOLANA : bridgeChain(id));
const NETWORKS = [ALL_CHAINS[0], SOLANA, ...ALL_CHAINS.slice(1)];

/** Less ETH than this on Base won't pay for a handful of trades. */
const LOW_ETH = parseEther("0.00002");
/** Kept back by Max when selling a network's own coin, so the network fee can still be paid. */
const KEEP_ETH = parseEther("0.0003");
const KEEP_USD: Record<number, number> = { 1: 2 };

const same = (a: Token, b: Token) => a.chainId === b.chainId && (onSolana(a) ? a.address === b.address : isAddressEqual(evm(a), evm(b)));
const onBase = (t: Token) => t.chainId === BASE_CHAIN.id;
const isNative = (t: Token) => {
  if (onSolana(t)) return t.address === SOL_NATIVE;
  const x = bridgeChain(t.chainId);
  return !!x && isAddressEqual(evm(t), nativeOf(x));
};
const num = (raw: bigint | string, d: number) => Number(formatUnits(BigInt(raw), d));
const nice = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 2 : n >= 1 ? 4 : 6 });
const show = (n: number, symbol: string) => (/^USD/.test(symbol) ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : nice(n));
const time = (s: number) => (s < 60 ? "Under a minute" : `About ${Math.ceil(s / 60)} min`);

/** What every wallet can pick: each network's stablecoins and its own coin. */
const LISTED: Token[] = ALL_CHAINS.flatMap((x) => [
  ...x.tokens.map((t) => ({ chainId: x.id, symbol: t.symbol, address: t.address, decimals: t.decimals, amount: "0", usd: 0 })),
  { chainId: x.id, symbol: x.coin, address: nativeOf(x), decimals: 18, amount: "0", usd: 0 },
]);
/** Can be sold, not bought. */
const FROM_SOLANA: Token[] = SOLANA.tokens.map((t) => ({ ...t, chainId: SOLANA.id, amount: "0", usd: 0 }));
const BASE_USDC = LISTED.find((t) => onBase(t) && t.symbol === "USDC")!;
const BASE_ETH = LISTED.find((t) => onBase(t) && t.symbol === "ETH")!;
const listed = (t: Token) => LISTED.some((l) => same(l, t));

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

const TokenLogo = ({ t, size }: { t: Token; size?: number }) => {
  const x = network(t.chainId);
  return <AssetLogo symbol={t.symbol} logo={t.logo ?? (isNative(t) ? x?.logo : undefined)} network={x?.logo} size={size} />;
};
const TokenButton = ({ t, disabled, onClick }: { t: Token; disabled: boolean; onClick: () => void }) => {
  const x = network(t.chainId);
  return <AssetButton symbol={t.symbol} sub={x?.name ?? ""} logo={t.logo ?? (isNative(t) ? x?.logo : undefined)} network={x?.logo} disabled={disabled} onClick={onClick} />;
};

function TokenSheet({ title, tokens, now, note, onPick, onClose }: { title: string; tokens: Token[]; now: Token; note?: string; onPick: (t: Token) => void; onClose: () => void }) {
  const tr = useTr();
  const [q, setQ] = useState("");
  const [net, setNet] = useState<number>();
  const find = q.trim().toLowerCase();
  const nets = NETWORKS.filter((x) => tokens.some((t) => t.chainId === x.id));
  const list = tokens.filter((t) => (!net || t.chainId === net) && (!find || t.symbol.toLowerCase().includes(find) || network(t.chainId)?.name.toLowerCase().includes(find) || t.address.toLowerCase() === find));
  return (
    <AssetSheet title={title} onClose={onClose}>
      {nets.length > 1 && (
        <>
          <input className="input" style={{ marginTop: 0, flex: "none" }} placeholder={tr("Search token or network")} aria-label={tr("Search token or network")} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="ax-nets" role="group" aria-label={tr("Network")}>
            <button type="button" className={net ? "" : "on"} aria-pressed={!net} onClick={() => setNet(undefined)}>{tr("All networks")}</button>
            {nets.map((x) => (
              <button key={x.id} type="button" className={net === x.id ? "on" : ""} aria-pressed={net === x.id} onClick={() => setNet(x.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.logo} alt="" width={20} height={20} loading="lazy" />
                {tr(x.name)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="ax-list" style={nets.length > 1 ? undefined : { height: "auto" }}>
        {list.map((t) => {
          const n = num(t.amount, t.decimals);
          return (
            <AssetRow
              key={`${t.chainId}:${t.address}`}
              logo={<TokenLogo t={t} size={36} />}
              title={t.symbol}
              sub={network(t.chainId)?.name}
              right={n ? (t.usd ? usd(t.usd) : nice(n)) : undefined}
              rightSub={n && t.usd ? nice(n) : undefined}
              on={same(t, now)}
              onClick={() => onPick(t)}
            />
          );
        })}
        {!list.length && <p className="ax-note">{tr("No match")}</p>}
      </div>
      {note && <p className="ax-note" style={{ margin: 0 }}>{tr(note)}</p>}
    </AssetSheet>
  );
}

export default function SwapCard({ geoBlocked }: { geoBlocked: boolean }) {
  const tr = useTr();
  const { address, connector } = useAccount();
  const { data: walletClient } = useWalletClient();
  // Email wallets live on Base only. Another wallet in this browser can pay from other networks for them.
  const embedded = !!connector?.id.startsWith("io.privy.wallet");
  const others = useOtherWallets();
  const [other, setOther] = useState<Payer & { name: string }>();
  const [otherError, setOtherError] = useState<string>();

  // Someone's Solana wallet, on its own next to the connected one. In Phantom and others it is the same wallet.
  const solWallets = useSolanaWallets();
  const [sol, setSol] = useState<{ address: string; wallet: SolanaWallet }>();
  const [solBalance, setSolBalance] = useState<Awaited<ReturnType<typeof getSolanaBalances>>>();
  /** The Solana side of the wallet that is connected. */
  const twin = solWallets.find((w) => !embedded && connector?.name && w.name.toLowerCase() === connector.name.toLowerCase());

  const [sellPick, setSellPick] = useState<Token>();
  const [buyPick, setBuyPick] = useState<Token>();
  /** The high price impact someone said yes to. */
  const [okay, setOkay] = useState<{ deal: string; pct: number }>();
  const [amount, setAmount] = useState("");
  const [sheet, setSheet] = useState<"sell" | "buy" | "payer">();
  const [tick, setTick] = useState(0);
  const [mine, setMine] = useState<BridgeBalances | null>();
  const [theirs, setTheirs] = useState<BridgeBalances | null>();
  const [base, setBase] = useState<{ ETH: bigint; USDC: bigint }>();
  const [contract, setContract] = useState(false);

  // ---- What the wallet holds: Base from Base itself, the other networks from LI.FI.
  useEffect(() => {
    setMine(undefined);
    setBase(undefined);
    if (!address || geoBlocked) return;
    let live = true;
    askBalances(address).then(
      (b) => live && setMine(b),
      () => live && setMine(null),
    );
    Promise.all([publicClient.getBalance({ address }), publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] })]).then(
      ([ETH, USDC]) => live && setBase({ ETH, USDC }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [address, geoBlocked, tick]);
  useEffect(() => {
    setTheirs(undefined);
    if (!other) return;
    let live = true;
    askBalances(other.address).then(
      (b) => live && setTheirs(b),
      () => live && setTheirs(null),
    );
    return () => {
      live = false;
    };
  }, [other, tick]);
  useEffect(() => {
    setOther(undefined);
    setSellPick(undefined);
    setBuyPick(undefined);
    setAmount("");
    setContract(false);
    // A contract wallet has its address on Base, but not always on other networks, so nothing is sent out to it there.
    // 0xef0100 marks a normal wallet with smart features (EIP-7702).
    if (!address) return;
    let live = true;
    publicClient.getCode({ address }).then((c) => live && setContract(!!c && c !== "0x" && !c.startsWith("0xef0100")), () => {});
    return () => {
      live = false;
    };
  }, [address]);
  const canLeave = !embedded && !contract;
  // A wallet that already allowed this site shows its Solana balance without a popup.
  useEffect(() => {
    if (!address || geoBlocked || sol) return;
    let live = true;
    const w = twin ?? (solWallets.length === 1 ? solWallets[0] : undefined);
    if (w) connectSolana(w, true).then((a) => live && a && setSol({ address: a, wallet: w }), () => {});
    return () => {
      live = false;
    };
  }, [address, geoBlocked, sol, twin, solWallets]);
  useEffect(() => (sol ? onSolanaChange(sol.wallet, (a) => a !== sol.address && setSol(a ? { address: a, wallet: sol.wallet } : undefined)) : undefined), [sol]);
  useEffect(() => {
    setSolBalance(undefined);
    if (!sol) return;
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // Free nodes are busy at times. Without a balance there is no price, so it keeps asking.
    const read = () =>
      void getSolanaBalances(sol.address).then(
        (b) => live && setSolBalance(b),
        () => live && (retry = setTimeout(read, 4_000)),
      );
    read();
    return () => {
      live = false;
      clearTimeout(retry);
    };
  }, [sol, tick]);

  const away = embedded ? theirs : mine;
  const held = useMemo<Token[]>(() => {
    const eth = [...(mine?.items ?? []), ...(theirs?.items ?? [])].find((t) => t.symbol === "ETH" && isNative(t) && t.amount !== "0");
    const price = eth ? eth.usd / num(eth.amount, 18) : 0;
    const here: Token[] = base
      ? [
          { ...BASE_USDC, amount: base.USDC.toString(), usd: num(base.USDC, 6) },
          { ...BASE_ETH, amount: base.ETH.toString(), usd: num(base.ETH, 18) * price },
        ].filter((t) => t.amount !== "0")
      : [];
    return [...here, ...(away?.items ?? []).filter((t) => !onBase(t)), ...(solBalance?.items ?? []).filter((t) => t.amount !== "0")].sort((a, b) => b.usd - a.usd);
  }, [mine, theirs, away, base, solBalance]);

  // Start with the most valuable thing that isn't already USDC on Base, going to USDC on Base.
  const first = held.find((t) => t.usd >= 1 && !same(t, BASE_USDC)) ?? BASE_ETH;
  const pickedSell = sellPick ?? first;
  const sell = held.find((t) => same(t, pickedSell)) ?? pickedSell;
  const buy = buyPick ?? BASE_USDC;
  const from = network(sell.chainId)!;
  const viaSolana = onSolana(sell);
  const to = bridgeChain(buy.chainId)!;
  const cross = sell.chainId !== buy.chainId;

  // ---- Prices follow what is typed. One of the two price sources is active, chosen by the tokens.
  const payer = viaSolana ? sol?.address : onBase(sell) || !embedded ? address : other?.address;
  const evmBridge = useBridge(address, embedded && !onBase(sell) ? other : undefined);
  const solBridge = useSolanaBridge(address, sol);
  // One that is under way is shown first, whatever is picked in the form.
  const busy = (s: string) => s === "sending" || s === "waiting" || s === "success";
  const bridge = busy(evmBridge.status) ? evmBridge : busy(solBridge.status) || viaSolana ? solBridge : evmBridge;
  const swap = useTokenSwap(walletClient, address);
  const have = BigInt(sell.amount);
  let want = 0n;
  try {
    want = parseUnits(amount || "0", sell.decimals);
  } catch {}
  const known = viaSolana ? !!solBalance : onBase(sell) ? !!base : !!away;
  const short = known && want > have;

  const ask = useMemo<BridgeAsk | undefined>(
    () => (cross && !viaSolana && payer && address && want > 0n ? { payer: payer as Address, account: address, chainId: sell.chainId, token: sell.address as Address, amount: want.toString(), toChainId: buy.chainId, toToken: buy.address as Address } : undefined),
    [cross, viaSolana, payer, address, want, sell.chainId, sell.address, buy.chainId, buy.address],
  );
  const asked = useDebounced(ask, 500);
  // LI.FI only prices what the Solana wallet really holds, so there is nothing to ask before the balance is known.
  const solAsk = useMemo<SolanaAsk | undefined>(
    () => (viaSolana && payer && address && known && !short && want > 0n ? { payer, account: address, chainId: sell.chainId, token: sell.address, amount: want.toString(), toChainId: buy.chainId, toToken: buy.address as Address } : undefined),
    [viaSolana, payer, address, known, short, want, sell.chainId, sell.address, buy.chainId, buy.address],
  );
  const solAsked = useDebounced(solAsk, 500);
  const { getQuote: solPrice, clear: solClear } = solBridge;
  useEffect(() => {
    if (geoBlocked) return;
    if (solAsked) void solPrice(solAsked);
    else solClear();
  }, [solAsked, solPrice, solClear, geoBlocked]);
  const { getQuote: bridgePrice, clear: bridgeClear } = evmBridge;
  useEffect(() => {
    if (geoBlocked) return;
    if (asked) void bridgePrice(asked);
    else bridgeClear();
  }, [asked, bridgePrice, bridgeClear, geoBlocked]);

  const { getQuote: swapPrice, cancel: swapClear } = swap;
  const swapFrom = sell.symbol === "ETH" ? "ETH" : "USDC";
  const swapAsk = !cross && address && want > 0n ? `${swapFrom}:${want}` : "";
  useEffect(() => {
    if (geoBlocked) return;
    swapClear();
    if (!swapAsk) return;
    const [f, w] = swapAsk.split(":");
    const t = setTimeout(() => void swapPrice(f as "ETH" | "USDC", BigInt(w)), 500);
    return () => clearTimeout(t);
  }, [swapAsk, swapPrice, swapClear, geoBlocked]);

  if (geoBlocked) return <GeoBlocked what="Swapping" note="You can still view your portfolio." />;

  const bq = viaSolana ? undefined : evmBridge.quote;
  const oq = viaSolana ? solBridge.quote : undefined;
  const sq = swap.quote;
  const price =
    oq && solAsk && oq.amount === solAsk.amount && oq.payer === solAsk.payer && oq.account === solAsk.account && oq.token === solAsk.token && oq.toToken === solAsk.toToken
      ? { out: oq.toAmount, min: oq.toAmountMin, inUsd: oq.inUsd, outUsd: oq.outUsd }
      : cross && bq && ask && bq.amount === ask.amount && bq.chainId === ask.chainId && bq.toChainId === ask.toChainId && bq.payer === ask.payer && isAddressEqual(bq.token, ask.token) && isAddressEqual(bq.toToken, ask.toToken)
      ? { out: bq.toAmount, min: bq.toAmountMin, inUsd: bq.inUsd, outUsd: bq.outUsd }
      : !cross && sq && sq.from === swapFrom && sq.sellAmount === want.toString()
        ? { out: sq.buyAmount, min: sq.minBuyAmount, inUsd: swapFrom === "USDC" ? num(sq.sellAmount, 6) : sq.ethUsd && num(sq.sellAmount, 18) * sq.ethUsd, outUsd: swapFrom === "ETH" ? num(sq.buyAmount, 6) : sq.ethUsd && num(sq.buyAmount, 18) * sq.ethUsd }
        : undefined;
  const impact = priceImpact(price?.inUsd, price?.outUsd);
  const high = impact !== undefined && impact >= HIGH_IMPACT;
  // A yes counts for this amount and these tokens, and not for a price that got clearly worse since.
  const deal = `${sell.chainId}:${sell.address}:${want}:${buy.chainId}:${buy.address}:${payer}`;
  const agreed = !high || (okay?.deal === deal && impact! <= okay.pct + 0.5);
  /** No dollar value known: an empty line, never $0.00. */
  const worth = (v: number | undefined) => (want === 0n ? usd(0) : v === undefined ? "\u00a0" : usd(v));
  const sending = bridge.status === "sending" || swap.status === "confirming" || swap.status === "pending";
  const step = cross ? bridge.step : swap.step;
  const error = cross ? bridge.error : swap.error;
  const pricing = (viaSolana ? !!solAsk : cross ? !!ask : !!swapAsk) && !price && !error;

  /** The suggested token stays put from the first key press on, even when more balances arrive after it. */
  const edit = (v: string) => {
    if (!sellPick) setSellPick(sell);
    setAmount(v);
  };
  const again = () => {
    evmBridge.reset();
    solBridge.reset();
    swap.cancel();
    setAmount("");
    setSellPick(undefined);
    setBuyPick(undefined);
    setTick((t) => t + 1);
  };
  /** Same network on both sides only works on Base. Otherwise the side that wasn't touched goes to USDC on Base. */
  const choose = (side: "sell" | "buy", t: Token) => {
    setSheet(undefined);
    if (same(t, side === "sell" ? sell : buy)) return;
    if (side === "sell" && onSolana(t) && !sol && twin) void payFromSolana(twin);
    let a = side === "sell" ? t : sell;
    let b = side === "buy" ? t : buy;
    if (same(a, b)) [a, b] = side === "sell" ? [t, onBase(t) && !same(sell, t) && onBase(sell) ? sell : same(t, BASE_USDC) ? BASE_ETH : BASE_USDC] : [onBase(t) && onBase(buy) ? buy : same(t, BASE_USDC) ? BASE_ETH : BASE_USDC, t];
    else if (a.chainId === b.chainId && !onBase(a)) side === "sell" ? (b = BASE_USDC) : (a = BASE_USDC);
    // Solana only goes to Base.
    if (onSolana(a) && !onBase(b)) b = BASE_USDC;
    if (!same(a, sell)) setAmount("");
    setSellPick(a);
    setBuyPick(b);
  };
  const canFlip = !viaSolana && (canLeave || onBase(sell));
  const flip = () => {
    // A token we don't list can be sold but not bought: come back to that network's own coin instead.
    const back = listed(sell) ? sell : (LISTED.find((l) => l.chainId === sell.chainId && isNative(l)) ?? BASE_USDC);
    setSellPick(buy);
    setBuyPick({ ...back, amount: "0", usd: 0 });
    setAmount("");
  };
  const part = (pct: number) => {
    if (pct < 100) return edit(inputAmount((have * BigInt(pct)) / 100n, sell.decimals));
    if (!isNative(sell)) return edit(inputAmount(have, sell.decimals));
    if (viaSolana) return edit(have > KEEP_SOL ? inputAmount(have - KEEP_SOL, 9) : "0");
    if (onBase(sell)) return edit(have > KEEP_ETH ? inputAmount(have - KEEP_ETH, 18) : "0");
    const share = sell.usd > 0 ? Math.min(1, (KEEP_USD[sell.chainId] ?? 0.3) / sell.usd) : 0;
    edit(inputAmount(have - (have * BigInt(Math.ceil(share * 1e6))) / 1_000_000n, sell.decimals));
  };
  const payWith = async (w: OtherWallet) => {
    setOtherError(undefined);
    try {
      const [a] = (await w.provider.request({ method: "eth_requestAccounts" })) as Address[];
      if (a) setOther({ address: getAddress(a), provider: w.provider, name: w.name });
      setSheet(undefined);
    } catch (e) {
      if (!isUserRejection(e)) setOtherError(`${w.name} didn't answer. Unlock it and try again.`);
    }
  };

  const payFromSolana = async (w: SolanaWallet) => {
    setOtherError(undefined);
    try {
      const a = await connectSolana(w);
      if (!a) {
        setOtherError(`${w.name} has no Solana account. Add one, then try again.`);
        return setSheet("payer");
      }
      setSol({ address: a, wallet: w });
      setSheet(undefined);
    } catch (e) {
      if (!isUserRejection(e) && !/reject|denied|cancel/i.test(String((e as Error)?.message))) {
        setOtherError(`${w.name} didn't answer. Unlock it and try again.`);
        setSheet("payer");
      }
    }
  };

  // ---- On its way, or done.
  if (address && bridge.status === "waiting" && bridge.pending) {
    const x = network(bridge.pending.chainId)!;
    const y = bridgeChain(bridge.pending.toChainId)!;
    return (
      <section className="card pad" aria-label={tr("Swap and bridge")}>
        <ol className="ax-steps" role="status">
          <li>
            <AssetLogo symbol={x.name} logo={x.logo} />
            <span className="ax-name">
              <b>{tr.rich("Sent on {0}", x.name)}</b>
              <a style={{ fontSize: 13 }} href={`${x.explorer}/tx/${bridge.pending.tx}`} target="_blank" rel="noopener noreferrer">{tr("View transaction")}</a>
            </span>
            <span className="ax-state">
              <SuccessCheck size={22} />
            </span>
          </li>
          <li>
            <AssetLogo symbol={y.name} logo={y.logo} />
            <span className="ax-name">
              <b>{tr.rich("Arriving on {0}", y.name)}</b>
              <small>{tr("You can leave this page")}</small>
            </span>
            <span className="ax-state">{tr("Pending")}</span>
          </li>
        </ol>
        <button type="button" className="btn btn-ghost ax-cta" onClick={again}>{tr("New swap")}</button>
      </section>
    );
  }
  if (address && (bridge.status === "success" || swap.status === "success")) {
    const r = bridge.status === "success" ? bridge.received : undefined;
    return (
      <section className="card pad" aria-label={tr("Swap and bridge")}>
        {r ? <Success kind="bridge" title={`Landed on ${bridgeChain(r.toChainId)?.name}`} line={r.amount && r.symbol ? `${show(Number(r.amount), r.symbol)} ${r.symbol}` : undefined} /> : <Success kind="swap" />}
        {r?.other && <p className="ax-note">{tr("This isn't exactly what you asked for: another token arrived, or only a part. It is in your wallet.")}</p>}
        <Link href="/baskets" className="btn btn-blue ax-cta">{tr("Buy stocks")}</Link>
        <button type="button" className="btn btn-ghost ax-cta" style={{ marginTop: 8 }} onClick={again}>{tr("New swap")}</button>
      </section>
    );
  }

  // ---- The form. Always there, with or without a wallet or funds.
  const noGas = known && have > 0n && !isNative(sell) && (viaSolana ? !solBalance?.gas.includes(SOLANA.id) : onBase(sell) ? base?.ETH === 0n : !away?.gas.includes(sell.chainId));
  const lowEth = !!price && !onBase(sell) && same(buy, BASE_USDC) && base !== undefined && base.ETH < LOW_ETH;
  const rate = price && want > 0n ? num(price.out, buy.decimals) / num(want, sell.decimals) : 0;
  // Solana sits right after Base, so nobody has to scroll past 34 networks to find it.
  const rest = [...LISTED.filter(onBase), ...FROM_SOLANA, ...LISTED.filter((l) => !onBase(l))];
  const all = [...held, ...rest.filter((l) => !held.some((h) => same(h, l)))];

  let cta: React.ReactNode;
  if (!address)
    cta = (
      <div style={{ marginTop: 18 }}>
        <ConnectPrompt text="Connect your wallet to swap." />
      </div>
    );
  else if (!payer)
    cta = (
      <button type="button" className="btn btn-blue ax-cta" onClick={() => setSheet("payer")}>{tr("Choose a wallet to pay from")}</button>
    );
  else
    cta = (
      <button type="button" className="btn btn-blue ax-cta" disabled={!price || short || !agreed || sending} aria-busy={sending || pricing || undefined} onClick={() => void (cross ? bridge.send() : swap.swap())}>
        {sending ? (tr(step) ?? tr("Confirm in your wallet")) : !want ? tr("Enter an amount") : short ? tr(`Not enough ${sell.symbol}`) : pricing ? tr("Getting a price…") : cross && sell.symbol === buy.symbol ? tr(`Bridge to ${to.name}`) : tr("Swap")}
      </button>
    );

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section className="card pad" aria-label={tr("Swap and bridge")}>
        <AssetPanel
          label="Sell"
          value={amount}
          onChange={edit}
          disabled={sending}
          foot={worth(price?.inUsd ?? (have > 0n && sell.usd > 0 ? (sell.usd / num(have, sell.decimals)) * num(want, sell.decimals) : undefined))}
          quick={have > 0n && <AssetQuick onPick={part} disabled={sending} />}
          right={payer && <>{tr.rich("Balance {0}", known ? nice(num(have, sell.decimals)) : "…")}</>}
        >
          <TokenButton t={sell} disabled={sending} onClick={() => setSheet("sell")} />
        </AssetPanel>
        <AssetArrow onClick={flip} disabled={sending || !canFlip} />
        <AssetPanel label="Buy" value={price ? show(num(price.out, buy.decimals), buy.symbol) : ""} pending={pricing} foot={worth(price?.outUsd)}>
          <TokenButton t={buy} disabled={sending} onClick={() => setSheet("buy")} />
        </AssetPanel>
        {price && (
          <AssetDetails
            line={`1 ${sell.symbol} = ${rate >= 1 ? nice(rate) : rate.toLocaleString("en-US", { maximumSignificantDigits: 4 })} ${buy.symbol}`}
            rows={[
              ["Minimum received", `${show(num(price.min, buy.decimals), buy.symbol)} ${buy.symbol}`],
              [cross ? "Total impact" : "Price impact", impactText(impact)],
              ...(cross && bq
                ? ([
                    ["Bridge fee", usd(Math.max(0, bq.inUsd - bq.outUsd))],
                    ["Estimated time", time(bq.seconds)],
                  ] as [string, string][])
                : oq
                  ? ([
                      ["Bridge fee", usd(Math.max(0, oq.inUsd - oq.outUsd))],
                      ["Estimated time", time(oq.seconds)],
                    ] as [string, string][])
                  : []),
            ]}
          />
        )}
        {price && high && (
          <div className="ax-warn">
            <p role="alert">{tr.rich("You get about {0} less than you pay ({1}).", impactText(impact), usd(price.inUsd! - price.outUsd!))}</p>
            <label className="ax-check">
              <input type="checkbox" checked={agreed} disabled={sending} onChange={(e) => setOkay(e.target.checked ? { deal, pct: impact! } : undefined)} />
              <span>{tr("I understand, continue anyway")}</span>
            </label>
          </div>
        )}
        {viaSolana && sol && (
          <p className="ax-note">{tr.rich("Paying from {0}. {1}", sol.wallet.name, <button type="button" className="linkish" disabled={sending} onClick={() => setSheet("payer")}>{tr("Change")}</button>)}</p>
        )}
        {embedded && other && !onBase(sell) && !viaSolana && (
          <p className="ax-note">{tr.rich("Paying from {0}. {1}", other.name, <button type="button" className="linkish" disabled={sending} onClick={() => setSheet("payer")}>{tr("Change")}</button>)}</p>
        )}
        {noGas && (
          <p className="ax-note">{tr.rich("No {0} on {1} for the network fee.", from.coin, from.name)}</p>
        )}
        {lowEth && (
          <p className="ax-note">{tr("No ETH on Base for gas.")}{" "}
            <button type="button" className="linkish" disabled={sending} onClick={() => setBuyPick(BASE_ETH)}>{tr("Buy ETH")}</button>
          </p>
        )}
        <SignSteps step={sending ? step : undefined} />
        {cta}
        {error && (
          <p className="err" role="alert">
            {tr(error)}
          </p>
        )}
      </section>

      {address && (
        <button type="button" className="btn btn-ghost" onClick={() => privyFund({ address, amount: "25" })}>{tr("Add funds")}</button>
      )}

      {sheet === "sell" && <TokenSheet title="Sell" tokens={all} now={sell} onPick={(t) => choose("sell", t)} onClose={() => setSheet(undefined)} />}
      {sheet === "buy" && (
        <TokenSheet
          title="Buy"
          tokens={all.filter((t) => !onSolana(t) && listed(t) && ((canLeave && !viaSolana) || onBase(t)))}
          now={buy}
          note={address && !canLeave ? `Your ${embedded ? "email" : "smart"} wallet receives on Base.` : undefined}
          onPick={(t) => choose("buy", t)}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === "payer" && address && (
        <AssetSheet title="Pay from" onClose={() => setSheet(undefined)}>
          <div className="ax-list" style={{ height: "auto" }}>
            {viaSolana &&
              solWallets.map((w) => (
                <AssetRow key={w.name} logo={<AssetLogo symbol={w.name} logo={w.icon} size={36} />} title={w.name} sub="Wallet in this browser" on={sol?.wallet.name === w.name} onClick={() => void payFromSolana(w)} />
              ))}
            {viaSolana && !solWallets.length && <p className="ax-note">{tr("No Solana wallet in this browser. Open Stock Port in a browser with Phantom or another Solana wallet.")}</p>}
            {!viaSolana && others.map((w) => (
              <AssetRow key={w.id} logo={<AssetLogo symbol={w.name} logo={w.icon} size={36} />} title={w.name} sub="Wallet in this browser" on={other?.name === w.name} onClick={() => void payWith(w)} />
            ))}
            {!viaSolana && <AssetRow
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
            />}
          </div>
          {otherError && (
            <p className="err" role="alert">
              {tr(otherError)}
            </p>
          )}
        </AssetSheet>
      )}
    </div>
  );
}
