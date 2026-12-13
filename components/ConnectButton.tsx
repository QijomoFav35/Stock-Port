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
import { OPEN_CONNECT } from "@/components/ConnectPrompt";

export default function ConnectButton({ className = "", full = false }: { className?: string; full?: boolean }) {
  const { address, isConnected, status } = useAccount();
  // After a refresh, wagmi takes a moment to reconnect. If this browser had a wallet connected last time, show the
  // Connected pill straight away instead of flashing "Connect" (the flag is just "1", no address is stored).
  const [hadWallet, setHadWallet] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    try {
      setHadWallet(localStorage.getItem("sp_had_wallet") === "1");
    } catch {}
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
  const { authenticated } = usePrivyState();

  // "Connect your wallet" links in cards open the same sign-in (only the top bar one listens).
  useEffect(() => {
    if (full) return;
    const onOpen = () => privyLogin();
    window.addEventListener(OPEN_CONNECT, onOpen);
    return () => window.removeEventListener(OPEN_CONNECT, onOpen);
  }, [full]);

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

  if (!full && !settled && (status === "reconnecting" || status === "connecting" || hadWallet)) {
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
        {authenticated && !isConnected ? "Connecting…" : "Connect"}
      </button>
    </div>
  );
}
