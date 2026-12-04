import { createConfig, fallback, http } from "wagmi";
import { base } from "wagmi/chains";
import { baseAccount, injected } from "wagmi/connectors";
import { farcasterMiniApp } from "@farcaster/miniapp-wagmi-connector";
import { rpcUrl } from "@/lib/rpc";

/**
 * Base Account (passkey smart wallet, no extension needed) + any injected wallet (MetaMask, Rabby,
 * Coinbase Wallet extension). Note: a `dataSuffix` set here would NOT reach connected-wallet txs
 * (wagmi #5248), so the Builder Code is attached per call in hooks/usePortBundle.ts.
 *
 * Installed wallets are also found through EIP-6963; ConnectButton shows only the popular ones (WALLET_ORDER).
 */
export const config = createConfig({
  chains: [base],
  connectors: [
    // Inside a Farcaster Mini App the host's wallet is used; MiniAppBoot connects it. Outside, it stays unused.
    farcasterMiniApp(),
    baseAccount({ appName: "Stock Port", preference: { telemetry: false } }),
    // MetaMask by name, so it shows even when another extension takes over window.ethereum.
    injected({ target: "metaMask" }),
    injected(),
  ],
  // Our /api/rpc proxy first; if it is busy or down, the public Base RPC, so reads keep working under load.
  transports: { [base.id]: fallback([http(rpcUrl(), { batch: { wait: 16 } }), http("https://mainnet.base.org")]) },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
