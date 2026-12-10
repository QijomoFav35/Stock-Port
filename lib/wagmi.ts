import { fallback, http } from "wagmi";
import { base } from "wagmi/chains";
import { createConfig } from "@privy-io/wagmi";
import { rpcUrl } from "@/lib/rpc";

/**
 * Wallets come from Privy (app/providers.tsx): email (Privy embedded wallet), Base Account, MetaMask,
 * Coinbase Wallet, Rainbow, Rabby, Phantom and WalletConnect. Privy's createConfig keeps no connectors of its own;
 * it hands wagmi the wallet the user picked. Note: a `dataSuffix` set here would NOT reach connected-wallet txs
 * (wagmi #5248), so the Builder Code is attached per call in hooks/usePortBundle.ts.
 *
 * Both IDs are public by design (they ship in every client). Allowed domains are set in each dashboard.
 */
export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "cmxh6pgwt00ka0glbqooijgrv";
export const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "a88bff1bd7038b3c95268a2df61d98b8";

export const config = createConfig({
  chains: [base],
  // Our /api/rpc proxy first; if it is busy or down, the public Base RPC, so reads keep working under load.
  transports: { [base.id]: fallback([http(rpcUrl(), { batch: { wait: 16 } }), http("https://mainnet.base.org")]) },
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
