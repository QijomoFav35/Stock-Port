"use client";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { config } from "@/lib/wagmi";
import { PRIVY_LOAD } from "@/lib/privyBus";

// Privy is ~400 kB: load it after the page is interactive (or at once when someone taps Connect).
const PrivyLayer = dynamic(() => import("@/components/PrivyLayer"), { ssr: false });

export default function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [privy, setPrivy] = useState(false);
  useEffect(() => {
    const go = () => setPrivy(true);
    window.addEventListener(PRIVY_LOAD, go);
    const w = window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
    const t = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 3000 }) : window.setTimeout(go, 1500);
    return () => {
      window.removeEventListener(PRIVY_LOAD, go);
      if (!w.requestIdleCallback) window.clearTimeout(t);
    };
  }, []);
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {children}
        {privy && <PrivyLayer />}
      </QueryClientProvider>
    </WagmiProvider>
  );
}
