"use client";
/**
 * Bridge to Base (client): quote, approve the exact amount, send on the chain the money is on, then wait for it on Base.
 * The rest of the app only knows Base, so the wallet is moved to the other chain here and moved back after sending.
 * A bridge that is under way is kept in this browser, so closing the page never loses sight of it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPublicClient, createWalletClient, custom, encodeFunctionData, erc20Abi, http, isAddressEqual, numberToHex, zeroAddress, type Address, type EIP1193Provider, type Hash } from "viem";
import { base } from "viem/chains";
import { getAccount } from "wagmi/actions";
import { config } from "@/lib/wagmi";
import { LIFI_DIAMOND, bridgeChain, checkBridgeTx, type BridgeChain, type BridgeQuote, type BridgeState, type Receive } from "@/lib/bridge";
import { isUserRejection, shortError } from "@/lib/walletCaps";

export type BridgeStatus = "idle" | "quoting" | "review" | "sending" | "waiting" | "success" | "error";
type Ask = { chainId: number; token: Address; amount: string; receive: Receive };
type Pending = { tx: Hash; chainId: number; at: number };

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
    return p && /^0x[0-9a-f]{64}$/i.test(p.tx) && bridgeChain(p.chainId) && Date.now() - p.at < KEEP_MS ? p : null;
  } catch {
    return null;
  }
}

async function fetchQuote(account: Address, ask: Ask): Promise<BridgeQuote> {
  const res = await fetch("/api/bridge/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account, ...ask }) });
  const j = await res.json().catch(() => ({}));
  if (res.status === 451) throw new Error("The bridge isn't available in your region.");
  if (!res.ok) throw new Error(j.message ?? "Couldn't get a price. Try again.");
  return j as BridgeQuote;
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
        params: [{ chainId, chainName: x.chain.name, nativeCurrency: x.chain.nativeCurrency, rpcUrls: [x.rpc], blockExplorerUrls: x.chain.blockExplorers ? [x.chain.blockExplorers.default.url] : undefined }],
      });
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (e2) {
      if (isUserRejection(e2)) throw e2;
      throw new Error(`Switch your wallet to ${x.name}, then try again.`);
    }
  }
}

const words = (e: unknown, x?: BridgeChain) => {
  const coin = x?.chain.nativeCurrency.symbol;
  if (x && /insufficient funds/i.test(String((e as Error)?.message))) return `Not enough ${coin} on ${x.name} for the network fee.`;
  return shortError(e).replace("Base didn't answer", x ? `${x.name} didn't answer` : "The bridge didn't answer");
};

export function useBridge(account: Address | undefined) {
  const [status, setStatus] = useState<BridgeStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<BridgeQuote>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [received, setReceived] = useState<{ amount?: string; symbol?: string }>();
  const running = useRef(false);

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
      const s = (await fetch(`/api/bridge/status?tx=${pending.tx}&chain=${pending.chainId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as BridgeState | null;
      if (!live) return;
      if (!s || s.state === "waiting") {
        // Often at first, then slowly: the slowest routes take many minutes.
        timer = setTimeout(look, Date.now() - pending.at < 3 * 60_000 ? 5_000 : 20_000);
        return;
      }
      save(account, null);
      setPending(null);
      if (s.state === "done") {
        setReceived({ amount: s.received, symbol: s.symbol });
        setStatus("success");
      } else {
        setStatus("error");
        setError(s.state === "refunded" ? "The bridge couldn't finish and sent your money back." : "The bridge didn't go through. Check the transaction in your wallet.");
      }
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pending, account]);

  const getQuote = useCallback(
    async (ask: Ask) => {
      if (!account) return;
      setStatus("quoting");
      setError(undefined);
      try {
        setQuote(await fetchQuote(account, ask));
        setStatus("review");
      } catch (e) {
        setStatus("error");
        setError(words(e));
      }
    },
    [account],
  );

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
    const x = bridgeChain(quote.chainId);
    let provider: EIP1193Provider | undefined;
    let moved = false;
    let sent: Hash | undefined;
    try {
      if (!x) throw new Error("Pick a network first.");
      const acct = getAccount(config);
      if (!acct.connector || !acct.address || !isAddressEqual(acct.address, account)) throw new Error("Connect your wallet to continue.");
      provider = (await acct.connector.getProvider()) as EIP1193Provider;
      setStatus("sending");
      setStep(`Switch to ${x.name} in your wallet`);
      moved = true;
      await moveTo(provider, x);

      const wallet = createWalletClient({ account, chain: x.chain, transport: custom(provider) });
      const reader = createPublicClient({ chain: x.chain, transport: http(x.rpc) });
      const amount = BigInt(quote.amount);
      const native = isAddressEqual(quote.token, zeroAddress);
      let use = quote;
      if (!native) {
        const token = { address: quote.token, abi: erc20Abi } as const;
        const have = await reader.readContract({ ...token, functionName: "allowance", args: [account, LIFI_DIAMOND] });
        if (have < amount) {
          // USDT on Ethereum only changes an allowance after it was set to zero.
          const steps = have > 0n && x.id === 1 ? [0n, amount] : [amount];
          for (const v of steps) {
            setStep(v === 0n ? "Reset the old approval in your wallet" : "Approve the exact amount in your wallet");
            const hash = await wallet.sendTransaction({ to: quote.token, data: encodeFunctionData({ ...token, functionName: "approve", args: [LIFI_DIAMOND, v] }) });
            setStep(`Waiting for ${x.name}`);
            const r = await reader.waitForTransactionReceipt({ hash, timeout: 180_000 });
            if (r.status !== "success") throw new Error("The approval didn't go through. Nothing was bridged.");
          }
          // Routes go stale within a minute or so. A fresh one must be as good as the one on screen.
          setStep("Checking the price");
          use = await fetchQuote(account, { chainId: quote.chainId, token: quote.token, amount: quote.amount, receive: quote.receive });
          if (BigInt(use.toAmountMin) * 1000n < BigInt(quote.toAmountMin) * 995n) {
            setQuote(use);
            setStep(undefined);
            setStatus("review");
            setError("The price changed. Check it and confirm again.");
            return;
          }
        }
      }
      if (use.chainId !== x.id || use.amount !== quote.amount || !isAddressEqual(use.token, quote.token)) throw new Error("The route changed. Try again.");
      checkBridgeTx(use.tx, { token: quote.token, amount, account });
      setStep("Confirm the bridge in your wallet");
      sent = await wallet.sendTransaction({ to: use.tx.to, data: use.tx.data, value: BigInt(use.tx.value) });
      // Saved before anything else can fail: from here the money is moving.
      const p = { tx: sent, chainId: x.id, at: Date.now() };
      save(account, p);
      setStep(`Waiting for ${x.name}`);
      const r = await reader.waitForTransactionReceipt({ hash: sent, timeout: 180_000 }).catch(() => null);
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
  }, [account, quote]);

  return { status, step, error, quote, pending, received, getQuote, send, reset };
}
