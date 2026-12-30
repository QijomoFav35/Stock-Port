"use client";
/**
 * Privy, loaded on its own after the page is up. It syncs the signed-in wallet into the app's wagmi config
 * (the same config object, so every wagmi hook in the app sees it) and answers login/logout events from lib/privyBus.
 */
import { useEffect, useRef } from "react";
import { useReconnect } from "wagmi";
import { PrivyProvider, useConnectWallet, useFundWallet, useLogin, useLogout, useModalStatus, usePrivy, useWallets } from "@privy-io/react-auth";
import { WagmiProvider } from "@privy-io/wagmi";
import { base } from "viem/chains";
import { config, PRIVY_APP_ID, WC_PROJECT_ID } from "@/lib/wagmi";
import { useTheme } from "@/lib/useTheme";
import { noteGone } from "@/lib/walletBus";
import { PRIVY_FUND, PRIVY_LOGIN, PRIVY_LOGOUT, playLeft, setPrivyState, type FundRequest } from "@/lib/privyBus";

/** Privy only signs people in on stockport.pro. On a developer's localhost, wallets connect without the sign-in. */
const LOCAL = process.env.NODE_ENV === "development";
/** A sign-in left over on localhost is always refused, and Privy then never finishes loading. */
if (LOCAL && typeof window !== "undefined") {
  try {
    for (const k of ["privy:token", "privy:pat", "privy:refresh_token", "privy:id_token"]) localStorage.removeItem(k);
    document.cookie = "privy-session=; path=/; max-age=0";
  } catch {}
}

function Bridge() {
  const { ready, authenticated, user } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { connectWallet } = useConnectWallet();
  const { reconnect } = useReconnect();
  const { login } = useLogin();
  const { logout } = useLogout();
  const { fundWallet } = useFundWallet();
  const fund = (r: FundRequest) => void fundWallet({ address: r.address, options: { chain: base, asset: "USDC", amount: r.amount } }).catch(() => {});
  const emailWallet = !!user?.linkedAccounts.some((a) => a.type === "wallet" && a.walletClientType === "privy");
  /** Privy ignores login() for someone already signed in, so a signed-in person whose wallet is locked needs connectWallet(). */
  const open = () => {
    (window as { __spLoginQueued?: boolean }).__spLoginQueued = false;
    setPrivyState({ landing: true });
    // The logo stays until the tray is on screen. Nothing opens for an email wallet, and a tray can fail to open.
    clearTimeout(done.current);
    done.current = setTimeout(() => setPrivyState({ opening: false }), 1_200);
    if (ready && authenticated && emailWallet) reconnect();
    else if (LOCAL || authenticated) connectWallet();
    else login();
  };
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  const { isOpen } = useModalStatus();
  const done = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!isOpen) return;
    clearTimeout(done.current);
    // Long enough to see the last piece land.
    done.current = setTimeout(() => setPrivyState({ opening: false }), 350);
  }, [isOpen]);
  const found = wallets.length;
  // A tap that came before Privy was ready opens as soon as it is. Someone already signed in may get their wallet back
  // by itself a moment later, and then there is nothing to ask.
  useEffect(() => {
    const w = window as { __spLoginQueued?: boolean };
    if (!ready || !w.__spLoginQueued) return;
    if (!authenticated || emailWallet) {
      const timer = setTimeout(() => latest.current(), playLeft());
      return () => clearTimeout(timer);
    }
    if (found) {
      w.__spLoginQueued = false;
      return setPrivyState({ opening: false });
    }
    const timer = setTimeout(() => latest.current(), walletsReady ? 600 : 2500);
    return () => clearTimeout(timer);
  }, [ready, authenticated, emailWallet, found, walletsReady]);
  // Privy never reports its wallets as ready on localhost, so nothing would reconnect there after a refresh.
  useEffect(() => {
    if (!LOCAL || !found) return;
    const timer = setTimeout(() => reconnect(), 300);
    return () => clearTimeout(timer);
  }, [found, reconnect]);
  const away = LOCAL ? !found : ready && !found && !emailWallet && (walletsReady || !authenticated);
  // We looked and nothing answered. Wallets can report a moment late, so wait before noting it.
  useEffect(() => {
    if (!away) return;
    const timer = setTimeout(() => noteGone(authenticated), LOCAL ? 6000 : 2500);
    return () => clearTimeout(timer);
  }, [away, authenticated]);
  useEffect(() => {
    setPrivyState({ ready, authenticated, away });
    const f = window as { __spFundQueued?: FundRequest };
    if (ready && f.__spFundQueued) {
      const r = f.__spFundQueued;
      f.__spFundQueued = undefined;
      fund(r);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, away]);
  useEffect(() => {
    const onLogin = () => latest.current();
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
  }, [logout, fundWallet]);
  return null;
}

export default function PrivyLayer() {
  const theme = useTheme();
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["email", "wallet"],
        appearance: {
          theme: theme === "night" ? "#1c2937" : "light",
          accentColor: theme === "night" ? "#2f55ff" : "#0000FF",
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
