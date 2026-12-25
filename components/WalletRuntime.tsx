"use client";
/** The one place that connects and reconnects wallets. Mounted once by WalletHost and kept across pages. */
import { useState } from "react";
import dynamic from "next/dynamic";
import { WagmiProvider } from "wagmi";
import { config } from "@/lib/wagmi";
import { hadSession } from "@/lib/walletBus";
import WalletContext from "@/components/WalletContext";

const PrivyLayer = dynamic(() => import("@/components/PrivyLayer"), { ssr: false });
const WalletFallback = dynamic(() => import("@/components/WalletFallback"), { ssr: false });

export default function WalletRuntime({ privy }: { privy: boolean }) {
  const [back] = useState(hadSession);
  return (
    <WagmiProvider config={config} reconnectOnMount={back}>
      <WalletContext>
        {privy && <PrivyLayer />}
        <WalletFallback />
      </WalletContext>
    </WagmiProvider>
  );
}
