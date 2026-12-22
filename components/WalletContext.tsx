"use client";
/**
 * Gives the wallet hooks (useAccount and the rest) to what is inside. Safe to use several times on one page: every copy
 * shares the same config and query cache. It only passes the config down. Connecting and reconnecting happen once, in
 * WalletRuntime, because a second wagmi provider mounting would start a reconnect in the middle of someone's trade.
 */
import { useEffect, useState, type ReactNode } from "react";
import { WagmiContext } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { config } from "@/lib/wagmi";
import { wantWallet } from "@/lib/walletBus";

let shared: QueryClient | undefined;
/** One cache in the browser, a new one per request on the server. */
const queryClient = () => (typeof window === "undefined" ? new QueryClient() : (shared ??= new QueryClient()));

export default function WalletContext({ children }: { children: ReactNode }) {
  const [client] = useState(queryClient);
  useEffect(wantWallet, []);
  return (
    <WagmiContext.Provider value={config}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </WagmiContext.Provider>
  );
}
