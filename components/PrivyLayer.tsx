"use client";
/**
 * Privy, loaded on its own after the page is up. It syncs the signed-in wallet into the app's wagmi config
 * (the same config object, so every wagmi hook in the app sees it) and answers login/logout events from lib/privyBus.
 */
import { useEffect } from "react";
import { PrivyProvider, useFundWallet, useLogin, useLogout, usePrivy } from "@privy-io/react-auth";
import { WagmiProvider } from "@privy-io/wagmi";
import { base } from "viem/chains";
import { config, PRIVY_APP_ID, WC_PROJECT_ID } from "@/lib/wagmi";
import { PRIVY_FUND, PRIVY_LOGIN, PRIVY_LOGOUT, setPrivyState, type FundRequest } from "@/lib/privyBus";

function Bridge() {
  const { ready, authenticated } = usePrivy();
  const { login } = useLogin();
  const { logout } = useLogout();
  const { fundWallet } = useFundWallet();
  const fund = (r: FundRequest) => void fundWallet({ address: r.address, options: { chain: base, asset: "USDC", amount: r.amount } }).catch(() => {});
  useEffect(() => {
    setPrivyState({ ready, authenticated });
    const w = window as { __spLoginQueued?: boolean };
    if (ready && w.__spLoginQueued) {
      w.__spLoginQueued = false;
      login();
    }
    const f = window as { __spFundQueued?: FundRequest };
    if (ready && f.__spFundQueued) {
      const r = f.__spFundQueued;
      f.__spFundQueued = undefined;
      fund(r);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, login]);
  useEffect(() => {
    const onLogin = () => login();
    const onLogout = () => void logout();
    const onFund = (e: Event) => fund((e as CustomEvent<FundRequest>).detail);
    window.addEventListener(PRIVY_LOGIN, onLogin);
    window.addEventListener(PRIVY_LOGOUT, onLogout);
    window.addEventListener(PRIVY_FUND, onFund);
    return () => {
      window.removeEventListener(PRIVY_LOGIN, onLogin);
      window.removeEventListener(PRIVY_LOGOUT, onLogout);
      window.removeEventListener(PRIVY_FUND, onFund);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [login, logout, fundWallet]);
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
