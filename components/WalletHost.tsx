"use client";
/**
 * Loads the wallet code when something needs it (lib/walletBus.ts). Privy (~400 kB) follows once the page is idle, or at
 * once when someone taps Connect. Also answers the "Connect your wallet" links inside cards.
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
    const w = window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const id = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 3000 }) : window.setTimeout(go, 1500);
    return () => (w.requestIdleCallback ? w.cancelIdleCallback?.(id) : window.clearTimeout(id));
  }, [wanted, privy]);

  return wanted ? <WalletRuntime privy={privy} /> : null;
}
