// Asks LI.FI for a small bridge into and out of every network we list and reads each answer. Nothing is signed or sent.
// A stopped route is a bug or a warning. No route can be a bad moment, or a network to take off the list. Takes a few
// minutes. Run: npm run check-bridge-live
import { BASE_CHAIN, BRIDGE_CHAINS } from "../lib/bridgeChains.ts";
import { ROUTES, checkBridgeCall } from "../lib/bridgeTx.ts";

const ZERO = "0x0000000000000000000000000000000000000000";
const PAYER = "0xB699dF6aC91E2e3420A9d11A853D8d34a33d7C89";
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const USDC = BASE_CHAIN.tokens[0].address;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(path, params) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(`https://li.quest/v1/${path}?${new URLSearchParams(params)}`).catch(() => null);
    if (r && r.status !== 429) return r.json().catch(() => ({}));
    await pause(15_000);
  }
  return {};
}
const count = { ok: 0, none: 0, stopped: 0 };
async function look(label, from, to, token, toToken, amount) {
  const q = await get("quote", { fromChain: from.id, toChain: to.id, fromToken: token, toToken, fromAmount: String(amount), fromAddress: PAYER, toAddress: ACCOUNT, slippage: "0.005", order: "FASTEST", allowDestinationCall: "false", allowBridges: ROUTES.join(), denyExchanges: "smartDeposits" });
  await pause(500);
  const t = q.transactionRequest;
  if (!t) {
    count.none++;
    return console.log(`NONE  ${label}`);
  }
  try {
    checkBridgeCall({ to: t.to, data: t.data, value: `0x${BigInt(t.value ?? 0).toString(16)}` }, { contract: from.contract, payer: PAYER, account: ACCOUNT, token, amount: BigInt(amount), toChainId: to.id, toToken, minimum: BigInt(q.estimate.toAmountMin) });
    count.ok++;
    console.log(`ok    ${label}: ${q.tool}, $${Number(q.estimate.toAmountUSD).toFixed(2)} of $${Number(q.estimate.fromAmountUSD).toFixed(2)}`);
  } catch (e) {
    count.stopped++;
    console.log(`STOP  ${label}: ${q.tool}, ${e.message}`);
  }
}
for (const x of BRIDGE_CHAINS) {
  const coin = x.native ?? ZERO;
  const price = Number((await get("token", { chain: x.id, token: coin })).priceUSD);
  if (price > 0) await look(`${x.name} ${x.coin} → Base USDC`, x, BASE_CHAIN, coin, USDC, BigInt(Math.floor((40 / price) * 1e6)) * 10n ** 12n);
  await look(`Base USDC → ${x.name} ${x.coin}`, BASE_CHAIN, x, USDC, coin, 40_000_000n);
  const usdc = x.tokens.find((t) => t.symbol === "USDC");
  if (usdc) {
    await look(`${x.name} USDC → Base USDC`, x, BASE_CHAIN, usdc.address, USDC, 40n * 10n ** BigInt(usdc.decimals));
    await look(`Base USDC → ${x.name} USDC`, BASE_CHAIN, x, USDC, usdc.address, 40_000_000n);
  }
}
console.log(`${count.ok} fine, ${count.none} without a route, ${count.stopped} stopped`);
process.exit(count.stopped ? 1 : 0);
