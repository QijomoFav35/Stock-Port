/**
 * Reads a LI.FI bridge call on an EVM network before the wallet opens. Pure functions, tested by scripts/check-bridge.mjs.
 *
 * Every call starts with LI.FI's BridgeData, which names a receiver. Whether the money really goes there depends on the
 * route behind it. Some routes only pass an order number on, and LI.FI's own contract says it can't tell what that order
 * holds. So only these functions may be called: in each one LI.FI's contract either compares the route's receiver with
 * BridgeData or wants a signature that covers it (read in lifinance/contracts, src/Facets, on Dec 30, 2026).
 * Left out on purpose: Relay (order number only), Symbiosis and Squid (free calls inside), smart deposits, Stargate and
 * Glacis (they add a fee in the network's coin on top of the amount).
 */
import { decodeFunctionData, getAddress, isAddressEqual, parseAbi, toFunctionSelector, zeroAddress, type Address, type Hex } from "viem";

export class BridgeTxError extends Error {
  why: string;
  constructor(why: string) {
    super(why);
    this.why = why;
  }
}
const stop = (why: string): never => {
  throw new BridgeTxError(why);
};

/** The names LI.FI knows these routes by. Asked for in every quote, so a route we can't read isn't offered. */
export const ROUTES = ["across", "mayan", "mayanWH", "mayanMCTP", "mayanFastMCTP", "gasZipBridge", "lifiIntents", "polymer", "polymerStandard", "layerswap", "near", "celercircle", "celercirclefast"];

const HEAD = "BridgeData b";
const DATA: Record<string, string> = {
  AcrossV4: "(bytes32 receiverAddress, bytes32 refundAddress, bytes32 sendingAssetId, bytes32 receivingAssetId, uint256 outputAmount, uint128 outputAmountMultiplier, bytes32 exclusiveRelayer, uint32 quoteTimestamp, uint32 fillDeadline, uint32 exclusivityParameter, bytes message)",
  AcrossV4Swap: "(uint8 swapApiTarget, bytes callData, bytes signature)",
  Mayan: "(bytes32 nonEVMReceiver, address mayanProtocol, bytes protocolData, address swapProtocol, bytes swapData, address middleToken, uint256 minMiddleAmount, address refundRecipient, uint256 mayanAmountIn)",
  GasZip: "(bytes32 receiverAddress, uint256 destinationChains)",
  LiFiIntentEscrowV2: "(bytes32 dstCallReceiver, bytes32 recipient, address depositAndRefundAddress, uint256 nonce, uint32 expires, uint32 fillDeadline, address inputOracle, bytes32 outputOracle, bytes32 outputSettler, bytes32 outputToken, uint128 outputAmountMultiplier, SwapData[] dstCallSwapData, bytes outputContext)",
  LayerSwap: "(bytes32 requestId, address depositoryReceiver, address refundRecipient, bytes32 nonEVMReceiver, bytes signature, uint256 deadline)",
  NEARIntents: "(bytes32 nonEVMReceiver, bytes32 destinationAsset, address depositAddress, bytes32 quoteId, uint256 deadline, uint256 minAmountOut, address refundRecipient, bytes signature)",
  PolymerCCTP: "(uint256 polymerTokenFee, uint256 maxCCTPFee, bytes32 nonEVMReceiver, bytes32 solanaReceiverATA, uint32 minFinalityThreshold, address refundRecipient, bytes hookData)",
  CelerCircleBridge: "(uint256 maxFee, uint32 minFinalityThreshold)",
};
const STRUCTS = [
  "struct BridgeData { bytes32 transactionId; string bridge; string integrator; address referrer; address sendingAssetId; address receiver; uint256 minAmount; uint256 destinationChainId; bool hasSourceSwaps; bool hasDestinationCall; }",
  "struct SwapData { address callTo; address approveTo; address sendingAssetId; address receivingAssetId; uint256 fromAmount; bytes callData; bool requiresDeposit; }",
];
const LINES = Object.entries(DATA).flatMap(([n, d]) => [
  `function startBridgeTokensVia${n}(${HEAD}, ${d} d) payable`,
  `function swapAndStartBridgeTokensVia${n}(${HEAD}, SwapData[] s, ${d} d) payable`,
]);
const ABI = parseAbi([...STRUCTS, ...LINES] as unknown as readonly string[]) as readonly { type: "function"; name: string; inputs: readonly unknown[] }[];
/** Selector and name of every function that may be called. */
export const ALLOWED = new Map<string, string>(ABI.map((f) => [toFunctionSelector(f as Parameters<typeof toFunctionSelector>[0]), f.name]));

type Swap = { sendingAssetId: Address; receivingAssetId: Address; fromAmount: bigint };
type Head = { sendingAssetId: Address; receiver: Address; minAmount: bigint; destinationChainId: bigint; hasSourceSwaps: boolean; hasDestinationCall: boolean };
export type BridgeWant = {
  /** LI.FI's contract on the network the money is on. */
  contract: Address;
  payer: Address;
  account: Address;
  token: Address;
  amount: bigint;
  toChainId: number;
  toToken: Address;
  /** The least that arrives, as shown to the person. */
  minimum: bigint;
};

/** Networks built like Base keep their wrapped ETH at the same address. */
const WETH_BASE = "0x4200000000000000000000000000000000000006";
const NATIVE_MARK = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const word = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}`;
const is = (w: unknown, a: string) => String(w).toLowerCase() === word(a);

export function checkBridgeCall(tx: { to: Address; data: Hex; value: Hex }, want: BridgeWant) {
  if (!isAddressEqual(tx.to, want.contract)) stop("the bridge pointed at an unknown contract");
  const native = isAddressEqual(want.token, zeroAddress);
  if (BigInt(tx.value) !== (native ? want.amount : 0n)) stop("the bridge asked for a different amount");
  if (!ALLOWED.has(tx.data.slice(0, 10).toLowerCase())) stop("this route can't be checked");
  let name = "";
  let args: readonly unknown[] = [];
  try {
    const r = decodeFunctionData({ abi: ABI, data: tx.data } as Parameters<typeof decodeFunctionData>[0]) as unknown as { functionName: string; args: readonly unknown[] };
    name = r.functionName;
    args = r.args;
  } catch {
    stop("the bridge call can't be read");
  }
  const b = args[0] as Head;
  const swaps = (args.length === 3 ? args[1] : []) as Swap[];
  const d = args[args.length - 1] as Record<string, unknown>;

  if (b.destinationChainId !== BigInt(want.toChainId)) stop("the bridge ends on another network");
  if (!isAddressEqual(b.receiver, want.account)) stop("the money would go to another address");
  if (b.hasDestinationCall) stop("the bridge runs extra steps on the way");
  if (b.hasSourceSwaps !== args.length > 2 || b.hasSourceSwaps !== swaps.length > 0) stop("the bridge call can't be read");
  // What leaves the wallet: the first step's token and amount, or the bridge's own when there is no step before it.
  if (!swaps.length) {
    if (!isAddressEqual(b.sendingAssetId, want.token) || b.minAmount !== want.amount) stop("the bridge asked for a different amount");
  } else {
    if (!isAddressEqual(swaps[0].sendingAssetId, want.token) || swaps[0].fromAmount !== want.amount) stop("the bridge asked for a different amount");
    if (!isAddressEqual(swaps[swaps.length - 1].receivingAssetId, b.sendingAssetId)) stop("a swap would end in another token");
  }

  // Where the money goes if the bridge can't finish.
  const mine = (a: unknown) => typeof a === "string" && [want.payer, want.account].some((m) => a.toLowerCase() === m.toLowerCase() || is(a, m));
  const back = d.refundRecipient ?? d.depositAndRefundAddress ?? d.refundAddress;
  if (back !== undefined && !mine(back)) stop("a refund would go to another address");

  const toNative = isAddressEqual(want.toToken, zeroAddress);
  const arrives = (w: unknown) => (toNative ? is(w, zeroAddress) || is(w, NATIVE_MARK) || want.toChainId !== 8453 || is(w, WETH_BASE) : is(w, want.toToken));
  // Routes that name the token and the least amount at the other end.
  if (/ViaAcrossV4$/.test(name)) {
    if (!is(d.receiverAddress, want.account)) stop("the money would go to another address");
    if (d.message !== "0x") stop("the bridge runs extra steps on the way");
    if (!arrives(d.receivingAssetId)) stop("the bridge ends in another token");
    const out = swaps.length ? (b.minAmount * (d.outputAmountMultiplier as bigint)) / 10n ** 18n : (d.outputAmount as bigint);
    if (out < want.minimum) stop("less would arrive than shown");
  } else if (/ViaAcrossV4Swap$/.test(name)) {
    // Only these two kinds are covered by the signature.
    if (Number(d.swapApiTarget) > 1) stop("this route can't be checked");
  } else if (/ViaLiFiIntentEscrowV2$/.test(name)) {
    if (!is(d.recipient, want.account)) stop("the money would go to another address");
    if (!arrives(d.outputToken)) stop("the bridge ends in another token");
    if ((b.minAmount * (d.outputAmountMultiplier as bigint)) / 10n ** 18n < want.minimum) stop("less would arrive than shown");
  } else if (/ViaNEARIntents$/.test(name)) {
    if (!arrives(d.destinationAsset)) stop("the bridge ends in another token");
    if ((d.minAmountOut as bigint) < want.minimum) stop("less would arrive than shown");
  } else if (/ViaGasZip$/.test(name)) {
    if (String(d.receiverAddress).toLowerCase() !== `${getAddress(want.account).toLowerCase()}${"0".repeat(24)}`) stop("the money would go to another address");
  }
  return name;
}
