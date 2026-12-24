/**
 * Bridge to Base through LI.FI (li.fi), which compares bridges and builds one tx on the chain the money is on.
 * Shared by the server (app/api/bridge) and the browser (hooks/useBridge.ts): both run checkBridgeTx, so a wrong
 * answer from LI.FI, or from us, never reaches the wallet.
 */
import { decodeAbiParameters, getAddress, isAddressEqual, zeroAddress, type Address, type Chain, type Hex } from "viem";
import { arbitrum, avalanche, base, bsc, mainnet, optimism, polygon } from "viem/chains";

/** LI.FI Diamond: the same address on every chain below. Tx target and only approved spender. */
export const LIFI_DIAMOND = getAddress("0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE");

export type BridgeToken = { symbol: string; address: Address; decimals: number };
export type BridgeChain = { id: number; name: string; chain: Chain; rpc: string; tokens: BridgeToken[]; /** Native coin kept for the network fee on Max. */ keep: number };

const t = (symbol: string, address: string, decimals = 6): BridgeToken => ({ symbol, address: getAddress(address), decimals });
const c = (chain: Chain, name: string, host: string, keep: number, tokens: BridgeToken[]): BridgeChain => ({
  id: chain.id,
  name,
  chain,
  rpc: `https://${host}.publicnode.com`,
  keep,
  tokens: [...tokens, { symbol: chain.nativeCurrency.symbol, address: zeroAddress, decimals: 18 }],
});

export const BRIDGE_CHAINS: BridgeChain[] = [
  c(mainnet, "Ethereum", "ethereum-rpc", 0.001, [t("USDC", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"), t("USDT", "0xdAC17F958D2ee523a2206206994597C13D831ec7")]),
  c(arbitrum, "Arbitrum", "arbitrum-one-rpc", 0.0002, [t("USDC", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"), t("USDT", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9")]),
  c(optimism, "Optimism", "optimism-rpc", 0.0002, [t("USDC", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85"), t("USDT", "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58")]),
  c(polygon, "Polygon", "polygon-bor-rpc", 1, [t("USDC", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359"), t("USDT", "0xc2132D05D31c914a87C6611C10748AEb04B58e8F")]),
  c(bsc, "BNB Chain", "bsc-rpc", 0.001, [t("USDC", "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", 18), t("USDT", "0x55d398326f99059fF775485246999027B3197955", 18)]),
  c(avalanche, "Avalanche", "avalanche-c-chain-rpc", 0.05, [t("USDC", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E"), t("USDT", "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7")]),
];
export const bridgeChain = (id: number) => BRIDGE_CHAINS.find((x) => x.id === id);

export type Receive = "USDC" | "ETH";
export const RECEIVE_DECIMALS: Record<Receive, number> = { USDC: 6, ETH: 18 };

export type BridgeBalance = { chainId: number; symbol: string; address: Address; amount: string; usd: number };
export type BridgeBalances = { items: BridgeBalance[]; /** Native coin per chain, for the network fee. */ gas: Record<string, string>; baseEth: string | null; missing: string[] };

export type BridgeQuote = {
  chainId: number;
  token: Address;
  amount: string;
  receive: Receive;
  toAmount: string;
  toAmountMin: string;
  inUsd: number;
  outUsd: number;
  gasUsd: number;
  seconds: number;
  tx: { to: Address; data: Hex; value: Hex };
};
export type BridgeState = { state: "waiting" | "done" | "refunded" | "failed"; received?: string; symbol?: string };

export class BridgeCheckError extends Error {
  constructor(reason: string) {
    super(`Stopped for your safety: ${reason}. Nothing was sent to your wallet.`);
  }
}

/** Every LI.FI bridge call starts with this struct. */
const BRIDGE_DATA = [
  {
    type: "tuple",
    components: [
      { name: "transactionId", type: "bytes32" },
      { name: "bridge", type: "string" },
      { name: "integrator", type: "string" },
      { name: "referrer", type: "address" },
      { name: "sendingAssetId", type: "address" },
      { name: "receiver", type: "address" },
      { name: "minAmount", type: "uint256" },
      { name: "destinationChainId", type: "uint256" },
      { name: "hasSourceSwaps", type: "bool" },
      { name: "hasDestinationCall", type: "bool" },
    ],
  },
] as const;

/** LI.FI's own contract, the exact amount, Base as destination and the user's own wallet as receiver. */
export function checkBridgeTx(tx: { to: Address; data: Hex; value: Hex }, want: { token: Address; amount: bigint; account: Address }) {
  if (!isAddressEqual(tx.to, LIFI_DIAMOND)) throw new BridgeCheckError("the bridge pointed at an unknown contract");
  const native = isAddressEqual(want.token, zeroAddress);
  if (BigInt(tx.value) !== (native ? want.amount : 0n)) throw new BridgeCheckError("the bridge asked for a different amount");
  let d;
  try {
    [d] = decodeAbiParameters(BRIDGE_DATA, `0x${tx.data.slice(10)}`);
  } catch {
    throw new BridgeCheckError("the bridge call can't be read");
  }
  if (d.destinationChainId !== BigInt(base.id)) throw new BridgeCheckError("the bridge doesn't end on Base");
  if (!isAddressEqual(d.receiver, want.account)) throw new BridgeCheckError("the money would go to another address");
  if (d.hasDestinationCall) throw new BridgeCheckError("the bridge runs extra steps on Base");
}
