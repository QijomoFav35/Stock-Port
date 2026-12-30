"use client";
/**
 * Connect: opens Privy's sign-in (email, or Base Account, MetaMask, Coinbase Wallet, Rainbow, Rabby, Phantom
 * and WalletConnect). Email users get a Privy embedded wallet on Base. Privy hands the chosen wallet to wagmi,
 * so every hook keeps working. Connected: the wallet menu (WalletMenu), whose Disconnect also signs out of Privy.
 */
import { useEffect, useState } from "react";
import { useAccount, useDisconnect } from "wagmi";
import { privyLogin, privyLogout, usePrivyState } from "@/lib/privyBus";
import ConnectFace from "@/components/ConnectFace";
import WalletMenu from "@/components/WalletMenu";
import { hadSession, noteConnected, noteGone } from "@/lib/walletBus";
import { warmSignIn } from "@/lib/walletWarm";
import { useSmoothWidth } from "@/lib/useSmoothWidth";
import { useTr } from "@/components/LangProvider";

export default function ConnectButton({ className = "", full = false }: { className?: string; full?: boolean }) {
  const tr = useTr();
  const { address, isConnected } = useAccount();
  // After a refresh a saved wallet takes a moment to come back: say so. Don't use wagmi's own status for this, it
  // reads "connecting" for people who never connected. In the top bar this only renders in the browser.
  const [hadWallet] = useState(() => !full && typeof window !== "undefined" && hadSession());
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 10_000); // never wait longer than this
    return () => clearTimeout(t);
  }, []);
  const { disconnect } = useDisconnect();
  const { authenticated, opening, away } = usePrivyState();
  useEffect(() => {
    if (!isConnected) return;
    noteConnected(authenticated);
    setSettled(true);
  }, [isConnected, authenticated]);

  const words = authenticated && !settled && !away ? tr("Connecting…") : tr("Connect");
  const ref = useSmoothWidth<HTMLButtonElement>(words);

  if (isConnected && address) {
    return (
      <WalletMenu
        address={address}
        className={className}
        onDisconnect={() => {
          noteGone(false);
          disconnect();
          if (authenticated) privyLogout();
        }}
      />
    );
  }

  // A locked wallet gives no address. Then this is a plain Connect button again, and tapping it brings up the unlock.
  if (!full && !settled && !opening && !away && hadWallet) {
    return (
      <div className={className}>
        <button className="btn btn-ghost btn-sm" style={{ whiteSpace: "nowrap" }} disabled aria-busy="true">{tr("Reconnecting…")}</button>
      </div>
    );
  }

  return (
    <div className={className} style={{ width: full ? "100%" : undefined }}>
      <button
        ref={ref}
        onClick={() => privyLogin()}
        onPointerEnter={warmSignIn}
        aria-busy={opening || undefined}
        className={`btn btn-blue cf ${full ? "" : "btn-sm"}`}
        style={{ width: full ? "100%" : undefined }}
      >
        <ConnectFace words={words} />
      </button>
    </div>
  );
}
