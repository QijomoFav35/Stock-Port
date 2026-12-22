// Builds one-stock buys and sells through the MCP server, then runs them on live Base state. Nothing is signed or sent.
//   1. npm run dev      2. npm run agent:sim -- [http://localhost:3000]
import { createPublicClient, erc20Abi, http, parseAbiItem } from "viem";
import { base } from "viem/chains";
const SITE = process.argv[2] ?? "http://localhost:3000";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const rpc = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL || "https://base-rpc.publicnode.com", { timeout: 30_000 }) });
let bad = 0;
const report = (ok, text) => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${text}`); };
async function tool(name, args) {
  const r = await fetch(`${SITE}/api/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const { result } = await r.json();
  return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
}
/** A wallet that recently received `token`, isn't a contract and holds at least `min`. */
async function holder(token, min, span = 1000n) {
  const head = await rpc.getBlockNumber();
  const event = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
  for (let i = 0n; i < 30n; i++) {
    const logs = await rpc.getLogs({ address: token, event, fromBlock: head - (i + 1n) * span + 1n, toBlock: head - i * span });
    const to = [...new Set(logs.map((l) => l.args.to))].slice(0, 100);
    if (!to.length) continue;
    const bals = await rpc.multicall({ contracts: to.map((a) => ({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [a] })) });
    for (const [k, b] of bals.entries()) {
      if (b.status !== "success" || b.result < min) continue;
      const code = await rpc.getCode({ address: to[k] });
      if (!code || code === "0x") return to[k];
    }
  }
}
async function simulate(label, account, plan, token, minGain) {
  const read = { to: token, abi: erc20Abi, functionName: "balanceOf", args: [account] };
  const { results } = await rpc.simulateCalls({ account, calls: [read, ...plan.transactions.map((t) => ({ to: t.to, data: t.data })), read] });
  const failed = results.findIndex((r) => r.status !== "success");
  if (failed >= 0) return report(false, `${label}: call ${failed} failed: ${results[failed].error?.shortMessage ?? "reverted"}`);
  const gain = results.at(-1).result - results[0].result;
  report(gain >= minGain, `${label}: ${plan.transactions.length} txs, got ${gain} (minimum ${minGain}), swap gas ${results.at(-2).gasUsed}`);
}
const rich = await holder(USDC, 50_000_000n, 5n);
if (!rich) throw new Error("no USDC holder found, try again");
const list = (await tool("stockport_markets", {})).stocks;
report(list.length === 12, `markets lists ${list.length} stocks`);
for (const symbol of ["NVDAc", "CRCLc"]) {
  const buy = await tool("stockport_buy_stock", { wallet: rich, stock: symbol, usdc: "5", eligible: true });
  if (buy.error) { report(false, `buy ${symbol}: ${buy.error}`); continue; }
  const swap = buy.transactions.at(-1);
  const token = `0x${swap.data.toLowerCase().split(USDC.slice(2).toLowerCase())[1].slice(24, 64)}`;
  const dec = await rpc.readContract({ address: token, abi: erc20Abi, functionName: "decimals" });
  await simulate(`buy ${symbol}`, rich, buy, token, BigInt(Math.round(Number(buy.minShares) * 10 ** dec)));
  const owner = await holder(token, 10n ** BigInt(dec) / 100n);
  if (!owner) { report(false, `no ${symbol} holder found to test a sell`); continue; }
  const sell = await tool("stockport_sell", { wallet: owner, stock: symbol, percent: 50 });
  if (sell.error) { report(false, `sell ${symbol}: ${sell.error}`); continue; }
  await simulate(`sell 50% ${symbol}`, owner, sell, USDC, BigInt(Math.round(Number(sell.minUsdc) * 1e6)));
}
const none = await tool("stockport_sell", { wallet: "0x00000000000000000000000000000000000A11cE", stock: "NVDA" });
report(/Nothing to sell/.test(none.error ?? ""), `empty wallet is refused: ${none.error}`);
const tight = await tool("stockport_buy_stock", { wallet: rich, stock: "NVDA", usdc: "999999", eligible: true });
report(/Spend between/.test(tight.error ?? ""), `oversized buy is refused: ${tight.error}`);
const undeclared = await tool("stockport_buy_stock", { wallet: rich, stock: "NVDA", usdc: "5" });
report(/eligible/.test(undeclared.error ?? ""), "a buy without the eligibility statement is refused");
process.exit(bad ? 1 : 0);
