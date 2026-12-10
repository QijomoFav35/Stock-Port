"use client";
import { useState, type ReactNode } from "react";
import { PrivyProvider } from "@privy-io/react-auth";
import { WagmiProvider } from "@privy-io/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { base } from "viem/chains";
import { config, PRIVY_APP_ID, WC_PROJECT_ID } from "@/lib/wagmi";

/** Privy signs people in (email or wallet) and passes the active wallet to wagmi. */
export default function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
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
      <QueryClientProvider client={queryClient}>
        <WagmiProvider config={config}>{children}</WagmiProvider>
      </QueryClientProvider>
    </PrivyProvider>
  );
}
