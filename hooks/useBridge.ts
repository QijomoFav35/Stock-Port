"use client";
/**
 * Move a token to another network (client): quote, approve the exact amount, send on the network the money is on, then wait for
 * it on the other side.
 * The rest of the app only knows Base, so the wallet is moved to the other network here and moved back after sending.
 * `from` is another wallet that pays, for people who signed in with email. Without it the connected wallet pays.
 * A bridge that is under way is kept in this browser, so closing the page never loses sight of it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPublicClient, createWalletClient, custom, defineChain, encodeFunctionData, erc20Abi, fallback, http, isAddressEqual, numberToHex, zeroAddress, type Address, type EIP1193Provider, type Hash, type Hex, type PublicClient } from "viem";
import { base } from "viem/chains";
import { getAccount } from "wagmi/actions";
import { config } from "@/lib/wagmi";
import { BridgeError, bridgeChain, checkBridgeTx, type BridgeAsk, type BridgeChain, type BridgeQuote } from "@/lib/bridge";
import { askQuote, askState } from "@/lib/bridgeClient";
import { withBuilderCode } from "@/lib/attribution";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { TxNotDone, waitMined } from "@/lib/waitMined";

export type BridgeStatus = "idle" | "quoting" | "review" | "sending" | "waiting" | "success" | "error";
export type Payer = { address: Address; provider: EIP1193Provider };
type Pending = { tx: Hash; chainId: number; toChainId: number; at: number };

const KEY = "sp_bridge";
const KEEP_MS = 24 * 3600_000;
const slot = (a: Address) => `${KEY}:${a.toLowerCase()}`;
function save(a: Address, p: Pending | null) {
  try {
    if (p) localStorage.setItem(slot(a), JSON.stringify(p));
    else localStorage.removeItem(slot(a));
  } catch {}
}
function load(a: Address): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(slot(a)) ?? "null") as Pending | null;
    return p && /^0x[0-9a-f]{64}$/i.test(p.tx) && bridgeChain(p.chainId) && bridgeChain(p.toChainId) && Date.now() - p.at < KEEP_MS ? p : null;
  } catch {
    return null;
  }
}

async function moveTo(p: EIP1193Provider, x: BridgeChain) {
  const chainId = numberToHex(x.id);
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    if (isUserRejection(e)) throw e;
    try {
      // The wallet doesn't know this chain yet.
      await p.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId, chainName: x.name, nativeCurrency: { name: x.coinName, symbol: x.coin, decimals: 18 }, rpcUrls: x.rpcs, blockExplorerUrls: x.explorer ? [x.explorer] : undefined }],
      });
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (e2) {
      if (isUserRejection(e2)) throw e2;
      throw new Error(`Switch your wallet to ${x.name}, then try again.`);
    }
  }
}

const words = (e: unknown, x?: BridgeChain) => {
  if (e instanceof BridgeError) return e.message;
  const coin = x?.coin;
  if (x && /insufficient funds/i.test(String((e as Error)?.message))) return `Not enough ${coin} on ${x.name} for the network fee.`;
  return shortError(e).replace("Base didn't answer", x ? `${x.name} didn't answer` : "The bridge didn't answer");
};

export function useBridge(account: Address | undefined, from?: Payer) {
  const [status, setStatus] = useState<BridgeStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<BridgeQuote>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [received, setReceived] = useState<{ amount?: string; symbol?: string; toChainId: number; other?: boolean }>();
  const running = useRef(false);
  /** Only the newest price request may answer. */
  const latest = useRef(0);
  const quotedAt = useRef(0);

  // Pick up a bridge that was under way when the page was closed. Another wallet starts clean.
  useEffect(() => {
    setQuote(undefined);
    setError(undefined);
    const p = account ? load(account) : null;
    setPending(p);
    setStatus(p ? "waiting" : "idle");
  }, [account]);

  useEffect(() => {
    if (!pending || !account) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const s = await askState(pending.tx, pending.chainId, pending.toChainId).catch(() => null);
      if (!live) return;
      if (!s || s.state === "waiting") {
        // Often at first, then slowly: the slowest routes take many minutes.
        timer = setTimeout(look, Date.now() - pending.at < 3 * 60_000 ? 5_000 : 20_000);
        return;
      }
      save(account, null);
      setPending(null);
      if (s.state === "done") {
        setReceived({ amount: s.received, symbol: s.symbol, toChainId: pending.toChainId, other: s.other });
        setStatus("success");
      } else {
        setStatus("error");
        setError(s.state === "refunded" ? "The bridge couldn't finish and sent your money back. It can come back as USDC or another token, on the network you sent from." : "The bridge didn't go through. Check the transaction in your wallet.");
      }
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pending, account]);

  const getQuote = useCallback(
    async (ask: BridgeAsk) => {
      if (running.current) return;
      const n = ++latest.current;
      setStatus("quoting");
      setError(undefined);
      try {
        const q = await askQuote(ask);
        if (n !== latest.current || running.current) return;
        quotedAt.current = Date.now();
        setQuote(q);
        setStatus("review");
      } catch (e) {
        if (n !== latest.current || running.current) return;
        setQuote(undefined);
        setStatus("error");
        setError(words(e));
      }
    },
    [],
  );

  /** Nothing to price: back to an empty form. A bridge under way is left alone. */
  const clear = useCallback(() => {
    latest.current++;
    setQuote(undefined);
    setError(undefined);
    setStatus((s) => (s === "quoting" || s === "review" || s === "error" ? "idle" : s));
  }, []);

  const reset = useCallback(() => {
    if (account) save(account, null);
    setPending(null);
    setQuote(undefined);
    setError(undefined);
    setReceived(undefined);
    setStatus("idle");
  }, [account]);

  const send = useCallback(async () => {
    if (!account || !quote || running.current) return;
    running.current = true;
    setError(undefined);
    const x = bridgeChain(quote.chainId);
    let provider: EIP1193Provider | undefined;
    let moved = false;
    let sent: Hash | undefined;
    try {
      if (!x) throw new Error("Pick a network first.");
      const acct = getAccount(config);
      const payer = from?.address ?? acct.address;
      if (!payer || !isAddressEqual(payer, quote.payer) || !isAddressEqual(account, quote.account)) throw new Error("The wallet changed. Get a new price.");
      provider = from?.provider ?? ((await acct.connector?.getProvider()) as EIP1193Provider | undefined);
      if (!provider) throw new Error("Connect your wallet to continue.");
      setStatus("sending");
      // Already there: some wallets, email ones included, only know Base and refuse any switch.
      const now = Number(await provider.request({ method: "eth_chainId" }).catch(() => 0));
      if (now !== x.id) {
        setStep(`Switch to ${x.name} in your wallet`);
        moved = x.id !== base.id;
        await moveTo(provider, x);
      }

      const chain = defineChain({ id: x.id, name: x.name, nativeCurrency: { name: x.coinName, symbol: x.coin, decimals: 18 }, rpcUrls: { default: { http: x.rpcs } } });
      const wallet = createWalletClient({ account: payer, chain, transport: custom(provider) });
      const reader = createPublicClient({ chain, transport: fallback(x.rpcs.map((u) => http(u, { timeout: 8_000 }))) });
      const amount = BigInt(quote.amount);
      // Every tx Stock Port sends on Base carries its Builder Code. It sits after the call data and changes nothing in it.
      const tag = (d: Hex) => (x.id === base.id ? withBuilderCode(d) : d);
      const native = isAddressEqual(quote.token, zeroAddress);
      let use = quote;
      let approved = false;
      if (!native) {
        const token = { address: quote.token, abi: erc20Abi } as const;
        const have = await reader.readContract({ ...token, functionName: "allowance", args: [payer, x.contract] });
        if (have < amount) {
          // USDT on Ethereum only changes an allowance after it was set to zero.
          const steps = have > 0n && x.id === 1 ? [0n, amount] : [amount];
          for (const v of steps) {
            setStep(v === 0n ? "Reset the old approval in your wallet" : "Approve the exact amount in your wallet");
            const hash = await wallet.sendTransaction({ to: quote.token, data: tag(encodeFunctionData({ ...token, functionName: "approve", args: [x.contract, v] })) });
            setStep(`Waiting for ${x.name}`);
            const r = await waitMined(hash, { client: reader as PublicClient });
            if (r.status !== "success") throw new Error("The approval didn't go through. Nothing was bridged.");
          }
          approved = true;
        }
      }
      // Routes go stale within a minute or so. A fresh one must be as good as the one on screen.
      if (approved || Date.now() - quotedAt.current > 45_000) {
        setStep("Checking the price");
        use = await askQuote({ payer, account, chainId: quote.chainId, token: quote.token, amount: quote.amount, toChainId: quote.toChainId, toToken: quote.toToken });
        quotedAt.current = Date.now();
        if (BigInt(use.toAmountMin) * 1000n < BigInt(quote.toAmountMin) * 995n) {
          setQuote(use);
          setStep(undefined);
          setStatus("review");
          setError("The price changed. Check it and confirm again.");
          return;
        }
      }
      if (use.chainId !== x.id || use.amount !== quote.amount || !isAddressEqual(use.token, quote.token)) throw new Error("The route changed. Try again.");
      checkBridgeTx(use.tx, { payer, account, chainId: x.id, toChainId: quote.toChainId, token: quote.token, toToken: quote.toToken, amount, minimum: BigInt(use.toAmountMin) });
      // A dry run on the network itself. A call that would fail there costs a fee and moves nothing.
      setStep("Checking the route");
      await reader.call({ account: payer, to: use.tx.to, data: use.tx.data, value: BigInt(use.tx.value) }).catch((e) => {
        if (/insufficient funds/i.test(String((e as Error)?.message))) throw e;
        if (/revert/i.test(String((e as Error)?.message))) throw new BridgeError("This bridge wouldn't go through right now. Try again.");
        // The node didn't answer: the wallet does its own dry run.
      });
      setStep("Confirm the bridge in your wallet");
      sent = await wallet.sendTransaction({ to: use.tx.to, data: tag(use.tx.data), value: BigInt(use.tx.value) });
      // Saved before anything else can fail: from here the money is moving.
      const p = { tx: sent, chainId: x.id, toChainId: quote.toChainId, at: Date.now() };
      save(account, p);
      setStep(`Waiting for ${x.name}`);
      // Not known yet: the page keeps following it. Cancelled in the wallet: there is nothing to follow.
      const r = await waitMined(sent, { client: reader as PublicClient, ms: 180_000 }).catch((e) => {
        if (e instanceof TxNotDone && e.why === "pending") return null;
        save(account, null);
        throw e;
      });
      if (r && r.status !== "success") {
        save(account, null);
        throw new Error("The bridge didn't go through. Your money didn't leave your wallet.");
      }
      setStep(undefined);
      setQuote(undefined);
      // A wallet can replace the tx (speed up), so follow the one that was mined.
      const final = r ? { ...p, tx: r.transactionHash } : p;
      save(account, final);
      setPending(final);
      setStatus("waiting");
    } catch (e) {
      setStep(undefined);
      if (isUserRejection(e)) return setStatus("review");
      setStatus("error");
      setError(words(e, x));
    } finally {
      running.current = false;
      // Everything else on Stock Port is on Base. A wallet that refuses is asked again at the next trade.
      if (moved && provider) void provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(base.id) }] }).catch(() => {});
    }
  }, [account, quote, from]);

  return { status, step, error, quote, pending, received, getQuote, send, reset, clear };
}
