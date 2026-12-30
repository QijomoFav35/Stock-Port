"use client";
/**
 * Bridge from a Solana wallet to the person's wallet on Base. Same shape as hooks/useBridge.ts, so the card treats both
 * alike. There is nothing to approve and no network to switch: one confirmation in the Solana wallet.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import type { BridgeStatus } from "@/hooks/useBridge";
import { BASE_CHAIN, BridgeError } from "@/lib/bridge";
import { SOLANA, getSolanaQuote, getSolanaState, type SolanaAsk, type SolanaQuote } from "@/lib/solana";
import { isSolSignature } from "@/lib/solanaTx";
import { sendSolana, type SolanaWallet } from "@/lib/solanaWallets";
import { isUserRejection, shortError } from "@/lib/walletCaps";

type Pending = { tx: string; chainId: number; toChainId: number; at: number };
const KEEP_MS = 24 * 3600_000;
/** A Solana transaction can be used for about a minute. Past this age a fresh one is made first. */
const FRESH_MS = 20_000;
const slot = (a: Address) => `sp_bridge_sol:${a.toLowerCase()}`;
function save(a: Address, p: Pending | null) {
  try {
    if (p) localStorage.setItem(slot(a), JSON.stringify(p));
    else localStorage.removeItem(slot(a));
  } catch {}
}
function load(a: Address): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(slot(a)) ?? "null") as Pending | null;
    return p && isSolSignature(p.tx) && Date.now() - p.at < KEEP_MS ? { tx: p.tx, at: p.at, chainId: SOLANA.id, toChainId: BASE_CHAIN.id } : null;
  } catch {
    return null;
  }
}
const words = (e: unknown) => (e instanceof BridgeError ? e.message : shortError(e).replace("Base didn't answer", "Solana didn't answer"));

export function useSolanaBridge(account: Address | undefined, from?: { address: string; wallet: SolanaWallet }) {
  const [status, setStatus] = useState<BridgeStatus>("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [quote, setQuote] = useState<SolanaQuote>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [received, setReceived] = useState<{ amount?: string; symbol?: string; toChainId: number; other?: boolean }>();
  const running = useRef(false);
  const latest = useRef(0);
  const quotedAt = useRef(0);
  const who = useRef(account);
  useEffect(() => {
    who.current = account;
  }, [account]);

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
      const s = await getSolanaState(pending.tx, pending.at).catch(() => null);
      if (!live) return;
      if (!s || s.state === "waiting") {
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

  const getQuote = useCallback(async (ask: SolanaAsk) => {
    if (running.current) return;
    const n = ++latest.current;
    setStatus("quoting");
    setError(undefined);
    try {
      const q = await getSolanaQuote(ask);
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
  }, []);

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
    try {
      if (!from || from.address !== quote.payer || quote.account !== account) throw new BridgeError("The wallet changed. Get a new price.");
      setStatus("sending");
      let use = quote;
      if (Date.now() - quotedAt.current > FRESH_MS) {
        setStep("Checking the price");
        const { payer, chainId, token, amount, toChainId, toToken } = quote;
        use = await getSolanaQuote({ payer, account, chainId, token, amount, toChainId, toToken });
        quotedAt.current = Date.now();
        // It must be as good as the one on screen.
        if (BigInt(use.toAmountMin) * 1000n < BigInt(quote.toAmountMin) * 995n) {
          setQuote(use);
          setStep(undefined);
          setStatus("review");
          setError("The price changed. Check it and confirm again.");
          return;
        }
      }
      if (who.current !== account) throw new BridgeError("The wallet changed. Get a new price.");
      setStep("Confirm the bridge in your wallet");
      const tx = await sendSolana(from.wallet, from.address, use.tx).catch((e) => {
        if (isUserRejection(e) || /reject|denied|cancel/i.test(String((e as Error)?.message))) throw Object.assign(new Error("rejected"), { code: 4001 });
        // The wallet sends by itself, so an error here doesn't prove that nothing was sent.
        throw new BridgeError("Your wallet gave an error. Check its activity before you try again.");
      });
      // Saved before anything else can fail: from here the money is moving.
      const p = { tx, chainId: SOLANA.id, toChainId: BASE_CHAIN.id, at: Date.now() };
      save(account, p);
      setStep(undefined);
      setQuote(undefined);
      if (who.current !== account) return;
      setPending(p);
      setStatus("waiting");
    } catch (e) {
      setStep(undefined);
      if (isUserRejection(e)) return setStatus("review");
      setQuote(undefined);
      setStatus("error");
      setError(words(e));
    } finally {
      running.current = false;
    }
  }, [account, quote, from]);

  return { status, step, error, quote, pending, received, getQuote, send, reset, clear };
}
