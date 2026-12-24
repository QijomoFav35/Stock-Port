"use client";
/** The one place that connects and reconnects wallets. Mounted once by WalletHost and kept across pages. */
import dynamic from "next/dynamic";
import { WagmiProvider } from "wagmi";
import { config } from "@/lib/wagmi";
import WalletContext from "@/components/WalletContext";

const PrivyLayer = dynamic(() => import("@/components/PrivyLayer"), { ssr: false });
const WalletFallback = dynamic(() => import("@/components/WalletFallback"), { ssr: false });

export default function WalletRuntime({ privy }: { privy: boolean }) {
  return (
    <WagmiProvider config={config}>
      <WalletContext>
        {privy && <PrivyLayer />}
        <WalletFallback />
      </WalletContext>
    </WagmiProvider>
  );
}
