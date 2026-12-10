"use client";
/**
 * Connect: opens Privy's sign-in (email, or Base Account, MetaMask, Coinbase Wallet, Rainbow, Rabby, Phantom
 * and WalletConnect). Email users get a Privy embedded wallet on Base. Privy hands the chosen wallet to wagmi,
 * so every hook keeps working. Connected: the wallet menu (WalletMenu), whose Disconnect also signs out of Privy.
 */
import { useEffect } from "react";
import { useAccount, useDisconnect } from "wagmi";
import { useLogin, useLogout, usePrivy } from "@privy-io/react-auth";
import Icon from "@/components/Icon";
import WalletMenu from "@/components/WalletMenu";
import { OPEN_CONNECT } from "@/components/ConnectPrompt";

export default function ConnectButton({ className = "", full = false }: { className?: string; full?: boolean }) {
  const { address, isConnected } = useAccount();
  const { disconnect } = useDisconnect();
  const { ready, authenticated } = usePrivy();
  const { login } = useLogin();
  const { logout } = useLogout();

  // "Connect your wallet" links in cards open the same sign-in (only the top bar one listens).
  useEffect(() => {
    if (full) return;
    const onOpen = () => login();
    window.addEventListener(OPEN_CONNECT, onOpen);
    return () => window.removeEventListener(OPEN_CONNECT, onOpen);
  }, [full, login]);

  if (isConnected && address) {
    return (
      <WalletMenu
        address={address}
        className={className}
        onDisconnect={() => {
          disconnect();
          if (authenticated) void logout();
        }}
      />
    );
  }

  return (
    <div className={className} style={{ width: full ? "100%" : undefined }}>
      <button
        onClick={() => login()}
        disabled={!ready}
        aria-busy={!ready || undefined}
        className={`btn btn-blue ${full ? "" : "btn-sm"}`}
        style={{ width: full ? "100%" : undefined }}
      >
        <Icon name="ph-wallet" size={18} />
        {authenticated && !isConnected ? "Connecting…" : "Connect"}
      </button>
    </div>
  );
}
