"use client";
/**
 * Loads the wallet code when something needs it (lib/walletBus.ts). Privy (~400 kB) keeps the browser busy while it
 * starts, so for new visitors it waits for a quiet moment: 5 seconds in, and 2 without a touch, scroll or key. It loads
 * at once when someone taps Connect, and soon after the page for people who were signed in. Also answers the "Connect your wallet" links inside cards.
 */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { PRIVY_LOAD, privyLogin } from "@/lib/privyBus";
import { hadSession, useWalletWanted, wantWallet } from "@/lib/walletBus";
import { OPEN_CONNECT } from "@/components/ConnectPrompt";

const WalletRuntime = dynamic(() => import("@/components/WalletRuntime"), { ssr: false });

export default function WalletHost() {
  const wanted = useWalletWanted();
  const [privy, setPrivy] = useState(false);

  useEffect(() => {
    if (hadSession()) wantWallet();
    const load = () => {
      wantWallet();
      setPrivy(true);
    };
    const connect = () => privyLogin();
    window.addEventListener(PRIVY_LOAD, load);
    window.addEventListener(OPEN_CONNECT, connect);
    return () => {
      window.removeEventListener(PRIVY_LOAD, load);
      window.removeEventListener(OPEN_CONNECT, connect);
    };
  }, []);

  useEffect(() => {
    if (!wanted || privy) return;
    const go = () => setPrivy(true);
    if (!hadSession()) {
      let last = 0;
      const start = Date.now();
      const busy = () => (last = Date.now());
      const on = ["pointerdown", "scroll", "keydown", "wheel"];
      for (const e of on) window.addEventListener(e, busy, { passive: true });
      const timer = setInterval(() => Date.now() - start > 5000 && Date.now() - last > 2000 && go(), 500);
      return () => {
        clearInterval(timer);
        for (const e of on) window.removeEventListener(e, busy);
      };
    }
    const w = window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const id = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 3000 }) : window.setTimeout(go, 1500);
    return () => (w.requestIdleCallback ? w.cancelIdleCallback?.(id) : window.clearTimeout(id));
  }, [wanted, privy]);

  return wanted ? <WalletRuntime privy={privy} /> : null;
}
