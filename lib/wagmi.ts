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
/**
 * Only add the Farcaster connector when the page runs inside a host (a frame, or the mobile app's webview).
 * On the normal website its provider talks to a parent window that isn't there, so its account check never answers,
 * wagmi's reconnect waits on it, and the connected wallet never gets a signer ("Connect a wallet first").
 */
const inMiniAppHost =
  typeof window !== "undefined" && (window.parent !== window || "ReactNativeWebView" in (window as unknown as Record<string, unknown>));

export const config = createConfig({
  chains: [base],
  connectors: [
    // Inside a Farcaster Mini App the host's wallet is used; MiniAppBoot connects it.
    ...(inMiniAppHost ? [farcasterMiniApp()] : []),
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
