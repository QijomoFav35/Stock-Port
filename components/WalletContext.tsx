"use client";
/**
 * Gives the wallet hooks (useAccount and the rest) to what is inside. Safe to use several times on one page: every copy
 * shares the same config and query cache. It only passes the config down. Connecting and reconnecting happen once, in
 * WalletRuntime, because a second wagmi provider mounting would start a reconnect in the middle of someone's trade.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { WagmiContext, createConfig, http } from "wagmi";
import { base } from "wagmi/chains";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { config } from "@/lib/wagmi";
import { wantWallet } from "@/lib/walletBus";

/**
 * The server draws every page without a wallet. The browser may already know the wallet by the time it takes a page
 * over, and React then throws the page away and draws it again. So the first pass uses this empty config, the same
 * picture the server drew, and the real one takes its place right after. Moving between pages skips the empty pass.
 */
const blank = createConfig({ chains: [base], transports: { [base.id]: http() }, storage: null, multiInjectedProviderDiscovery: false, ssr: true });
const never = () => () => {};

let shared: QueryClient | undefined;
/** One cache in the browser, a new one per request on the server. */
const queryClient = () => (typeof window === "undefined" ? new QueryClient() : (shared ??= new QueryClient()));

export default function WalletContext({ children }: { children: ReactNode }) {
  const [client] = useState(queryClient);
  const current = useSyncExternalStore<typeof config>(
    never,
    () => config,
    () => blank as unknown as typeof config,
  );
  useEffect(wantWallet, []);
  return (
    <WagmiContext.Provider value={current}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </WagmiContext.Provider>
  );
}
