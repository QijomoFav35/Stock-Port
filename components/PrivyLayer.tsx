"use client";
/**
 * Privy, loaded on its own after the page is up. It syncs the signed-in wallet into the app's wagmi config
 * (the same config object, so every wagmi hook in the app sees it) and answers login/logout events from lib/privyBus.
 */
import { useEffect } from "react";
import { PrivyProvider, useLogin, useLogout, usePrivy } from "@privy-io/react-auth";
import { WagmiProvider } from "@privy-io/wagmi";
import { base } from "viem/chains";
import { config, PRIVY_APP_ID, WC_PROJECT_ID } from "@/lib/wagmi";
import { PRIVY_LOGIN, PRIVY_LOGOUT, setPrivyState } from "@/lib/privyBus";

function Bridge() {
  const { ready, authenticated } = usePrivy();
  const { login } = useLogin();
  const { logout } = useLogout();
  useEffect(() => {
    setPrivyState({ ready, authenticated });
    const w = window as { __spLoginQueued?: boolean };
    if (ready && w.__spLoginQueued) {
      w.__spLoginQueued = false;
      login();
    }
  }, [ready, authenticated, login]);
  useEffect(() => {
    const onLogin = () => login();
    const onLogout = () => void logout();
    window.addEventListener(PRIVY_LOGIN, onLogin);
    window.addEventListener(PRIVY_LOGOUT, onLogout);
    return () => {
      window.removeEventListener(PRIVY_LOGIN, onLogin);
      window.removeEventListener(PRIVY_LOGOUT, onLogout);
    };
  }, [login, logout]);
  return null;
}

export default function PrivyLayer() {
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["email", "wallet"],
        appearance: {
          theme: "light",
          accentColor: "#0000FF",
          logo: "https://www.stockport.pro/icon.svg",
          showWalletLoginFirst: false,
          walletChainType: "ethereum-only",
          walletList: ["base_account", "metamask", "coinbase_wallet", "rainbow", "rabby_wallet", "phantom", "wallet_connect"],
        },
        embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" } },
        defaultChain: base,
        supportedChains: [base],
        walletConnectCloudProjectId: WC_PROJECT_ID,
      }}
    >
      <WagmiProvider config={config}>
        <Bridge />
      </WagmiProvider>
    </PrivyProvider>
  );
}
