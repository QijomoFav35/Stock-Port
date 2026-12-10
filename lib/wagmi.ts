import { createConfig, fallback, http } from "wagmi";
import { base } from "wagmi/chains";
import { baseAccount, injected, walletConnect } from "wagmi/connectors";
import { createCDPEmbeddedWalletConnector } from "@coinbase/cdp-wagmi";
import { rpcUrl } from "@/lib/rpc";

/**
 * Base Account (passkey smart wallet, no extension needed) + any injected wallet (MetaMask, Rabby,
 * Coinbase Wallet extension). Note: a `dataSuffix` set here would NOT reach connected-wallet txs
 * (wagmi #5248), so the Builder Code is attached per call in hooks/usePortBundle.ts.
 *
 * Installed wallets are also found through EIP-6963; ConnectButton shows only the popular ones (WALLET_ORDER).
 * WalletConnect gives desktop users without an extension a QR code to scan with any phone wallet.
 * The Reown project ID is public by design (it ships in every client); allowed domains are set on dashboard.reown.com.
 */
/**
 * Email sign-in: a Coinbase (CDP) embedded smart account, created on first login. No extension, no seed phrase.
 * Allowed origins are set in CDP Portal → Embedded Wallets → Security. Browser-only, so it is skipped on the server.
 */
const CDP_PROJECT_ID = process.env.NEXT_PUBLIC_CDP_PROJECT_ID || "dda64d7f-06be-4748-97b9-335fff58a735";
const emailWallet =
  typeof window === "undefined" || process.env.NEXT_PUBLIC_EMAIL_SIGNIN !== "1"
    ? []
    : [
        createCDPEmbeddedWalletConnector({
          cdpConfig: { projectId: CDP_PROJECT_ID, ethereum: { createOnLogin: "smart" }, disableAnalytics: true },
          providerConfig: { chains: [base], transports: { [base.id]: http(rpcUrl()) } },
        }),
      ];

const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "a88bff1bd7038b3c95268a2df61d98b8";

export const config = createConfig({
  chains: [base],
  connectors: [
    baseAccount({ appName: "Stock Port", preference: { telemetry: false } }),
    // MetaMask by name, so it shows even when another extension takes over window.ethereum.
    injected({ target: "metaMask" }),
    injected(),
    ...emailWallet,
    walletConnect({
      projectId: WC_PROJECT_ID,
      showQrModal: true,
      metadata: {
        name: "Stock Port",
        description: "Tokenized stock baskets on Base",
        url: "https://www.stockport.pro",
        icons: ["https://www.stockport.pro/icon.svg"],
      },
      qrModalOptions: { themeMode: "light" },
    }),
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
