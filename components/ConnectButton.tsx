"use client";
/**
 * Connect: opens Privy's sign-in (email, or Base Account, MetaMask, Coinbase Wallet, Rainbow, Rabby, Phantom
 * and WalletConnect). Email users get a Privy embedded wallet on Base. Privy hands the chosen wallet to wagmi,
 * so every hook keeps working. Connected: the wallet menu (WalletMenu), whose Disconnect also signs out of Privy.
 */
import { useEffect, useState } from "react";
import { useAccount, useDisconnect } from "wagmi";
import { privyLogin, privyLogout, usePrivyState } from "@/lib/privyBus";
import Icon from "@/components/Icon";
import WalletMenu from "@/components/WalletMenu";
import { hadSession } from "@/lib/walletBus";

export default function ConnectButton({ className = "", full = false }: { className?: string; full?: boolean }) {
  const { address, isConnected, status } = useAccount();
  // After a refresh, wagmi takes a moment to reconnect. If this browser had a wallet connected last time, show the
  // Connected pill straight away instead of flashing "Connect" (the flag is just "1", no address is stored).
  // In the top bar this only renders in the browser, so the flag is read before the first paint.
  const [hadWallet] = useState(() => !full && typeof window !== "undefined" && hadSession());
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 4000); // never wait longer than this
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    try {
      if (isConnected) localStorage.setItem("sp_had_wallet", "1");
    } catch {}
    if (isConnected) setSettled(true);
  }, [isConnected]);
  const { disconnect } = useDisconnect();
  const { authenticated, opening, away } = usePrivyState();

  if (isConnected && address) {
    return (
      <WalletMenu
        address={address}
        className={className}
        onDisconnect={() => {
          try {
            localStorage.removeItem("sp_had_wallet");
          } catch {}
          disconnect();
          if (authenticated) privyLogout();
        }}
      />
    );
  }

  // A locked wallet gives no address. Then this is a plain Connect button again, and tapping it brings up the unlock.
  if (!full && !settled && !opening && !away && (status === "reconnecting" || status === "connecting" || hadWallet)) {
    return (
      <div className={className}>
        <button className="btn btn-ghost btn-sm" style={{ whiteSpace: "nowrap" }} disabled aria-busy="true">
          <span className="live" />
          Connected
        </button>
      </div>
    );
  }

  return (
    <div className={className} style={{ width: full ? "100%" : undefined }}>
      <button
        onClick={() => privyLogin()}
        className={`btn btn-blue ${full ? "" : "btn-sm"}`}
        style={{ width: full ? "100%" : undefined }}
      >
        <Icon name="ph-wallet" size={18} />
        {opening ? "Opening…" : authenticated && !settled && !away ? "Connecting…" : "Connect"}
      </button>
    </div>
  );
}
