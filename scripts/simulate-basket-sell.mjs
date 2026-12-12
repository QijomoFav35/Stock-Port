#!/usr/bin/env node
/**
 * Dry-run BasketSell against live Base mainnet state, without deploying or spending anything.
 *
 *   npm run basket:build   # compiles contracts/BasketSell.sol into build/
 *   npm run basket:sim     # simulates with eth_simulateV1
 *
 * A fresh test wallet is given USDC inside the simulation (state override, nothing real moves) and buys a little of each
 * Big 7 stock on Aerodrome. Then it:
 *   A. approves Permit2 for exactly the amount sold (as the app does: never unlimited), signs ONE Permit2 batch, calls sell(): all 7 sold in one tx,
 *      USDC lands in the wallet, BasketSell keeps no stock and leaves no router allowance.
 *   B. another address submits the same signature: refused.
 *   C. the wallet submits the same signature twice: the second is refused (nonce used).
 * Uses BASE_RPC_URL if set (needs eth_simulateV1), else mainnet.base.org.
 */
import { readFileSync } from "node:fs";
import {
  createPublicClient,
  encodeAbiParameters,
  keccak256,
  pad,
  toHex,
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  parseAbiItem,
  zeroAddress,
} from "viem";
import { base } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const RPC = process.env.BASE_RPC_URL || "https://mainnet.base.org";
// Public endpoints allow a few requests per second: space them out and retry on 429.
const GAP_MS = Number(process.env.SIM_GAP_MS || 300);
let nextAt = 0;
const paced = async (...args) => {
  const wait = Math.max(0, nextAt - Date.now());
  nextAt = Math.max(Date.now(), nextAt) + GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return fetch(...args);
};
const client = createPublicClient({ chain: base, transport: http(RPC, { fetchFn: paced, retryCount: 8, retryDelay: 1500 }) });

const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const ROUTER = "0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const HELPER = "0x00000000000000000000000000000000000ba5e7";
const ATTACKER = "0x0000000000000000000000000000000000000bad";
const STOCKS = {
  AAPLc: "0xb200000000000000000000C2e324d24d7eEcd1fb",
  MSFTc: "0xB200000000000000000000Ab99cFa739E253872B",
  GOOGLc: "0xb2000000000000000000002D0BA3164cc74f58B7",
  AMZNc: "0xb200000000000000000000d9192b6B456483C2E8",
  METAc: "0xb2000000000000000000008bC8786B856E61707C",
  NVDAc: "0xb20000000000000000000078ee7ce2fE4908108C",
  TSLAc: "0xb2000000000000000000001e800a7f5189430cD0",
};
const AMOUNT = 1_000_000n; // 0.01 share of each stock is sold (8 decimals)
const BUY_USDC = 25_000_000n; // $25 of each stock is bought first, so 0.01 share is always covered
const USDC_BALANCE_SLOT = 9n; // FiatTokenV2_2 balanceAndBlacklistStates mapping

const creation = "0x" + readFileSync("build/contracts_BasketSell_sol_BasketSell.bin", "utf8").trim();
const abi = JSON.parse(readFileSync("build/contracts_BasketSell_sol_BasketSell.abi", "utf8"));

const routerAbi = [parseAbiItem("function factory() view returns (address)")];
const factoryAbi = [
  parseAbiItem("function tickSpacings() view returns (int24[])"),
  parseAbiItem("function getPool(address,address,int24) view returns (address)"),
];

async function deepestTickSpacing(token) {
  const factory = await client.readContract({ address: ROUTER, abi: routerAbi, functionName: "factory" });
  const spacings = await client.readContract({ address: factory, abi: factoryAbi, functionName: "tickSpacings" });
  let best;
  for (const ts of spacings) {
    const pool = await client.readContract({ address: factory, abi: factoryAbi, functionName: "getPool", args: [USDC, token, ts] }).catch(() => zeroAddress);
    if (pool === zeroAddress) continue;
    const usdc = await client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [pool] });
    if (!best || usdc > best.usdc) best = { ts, pool, usdc };
  }
  if (!best) throw new Error(`no Aerodrome USDC pool for ${token}`);
  return best;
}

const call = (from, to, data) => ({ from, to, data });
const erc20 = (fn, args) => encodeFunctionData({ abi: erc20Abi, functionName: fn, args });

async function main() {
  // Runtime code = what the constructor returns. eth_call on the creation code gives it without deploying.
  const { data: runtime } = await client.call({ data: creation });
  if (!runtime || runtime === "0x") throw new Error("could not build runtime code: run npm run basket:build first");
  const user = privateKeyToAccount(generatePrivateKey());
  const symbols = Object.keys(STOCKS);
  console.log(`RPC ${RPC}\ntest wallet ${user.address}`);

  const legs = [];
  for (const s of symbols) {
    const token = getAddress(STOCKS[s]);
    const pool = await deepestTickSpacing(token);
    legs.push({ s, token, ts: pool.ts });
    console.log(`${s.padEnd(7)} pool ts=${pool.ts} usdc=${Number(pool.usdc) / 1e6}`);
  }

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const permit = { permitted: legs.map((l) => ({ token: l.token, amount: AMOUNT })), nonce: 123456789n, deadline };
  const sig = await user.signTypedData({
    domain: { name: "Permit2", chainId: base.id, verifyingContract: PERMIT2 },
    types: {
      PermitBatchTransferFrom: [
        { name: "permitted", type: "TokenPermissions[]" },
        { name: "spender", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
      TokenPermissions: [
        { name: "token", type: "address" },
        { name: "amount", type: "uint256" },
      ],
    },
    primaryType: "PermitBatchTransferFrom",
    message: { ...permit, spender: HELPER },
  });
  const sellData = encodeFunctionData({ abi, functionName: "sell", args: [permit, sig, legs.map((l) => ({ tickSpacing: l.ts, minUsdc: 1n })), deadline] });

  const buyAbi = [
    {
      type: "function",
      name: "exactInputSingle",
      stateMutability: "payable",
      inputs: [
        {
          type: "tuple",
          name: "p",
          components: [
            { type: "address", name: "tokenIn" },
            { type: "address", name: "tokenOut" },
            { type: "int24", name: "tickSpacing" },
            { type: "address", name: "recipient" },
            { type: "uint256", name: "deadline" },
            { type: "uint256", name: "amountIn" },
            { type: "uint256", name: "amountOutMinimum" },
            { type: "uint160", name: "sqrtPriceLimitX96" },
          ],
        },
      ],
      outputs: [{ type: "uint256" }],
    },
  ];
  const buy = (l) =>
    encodeFunctionData({
      abi: buyAbi,
      functionName: "exactInputSingle",
      args: [{ tokenIn: USDC, tokenOut: l.token, tickSpacing: l.ts, recipient: user.address, deadline, amountIn: BUY_USDC, amountOutMinimum: AMOUNT, sqrtPriceLimitX96: 0n }],
    });
  const setup = [
    call(user.address, USDC, erc20("approve", [ROUTER, BUY_USDC * BigInt(legs.length)])),
    ...legs.map((l) => call(user.address, ROUTER, buy(l))),
    ...legs.map((l) => call(user.address, l.token, erc20("approve", [PERMIT2, AMOUNT]))),
  ];
  const checks = [
    call(user.address, USDC, erc20("balanceOf", [user.address])),
    ...legs.map((l) => call(user.address, l.token, erc20("balanceOf", [HELPER]))),
    ...legs.map((l) => call(user.address, l.token, erc20("allowance", [HELPER, ROUTER]))),
  ];
  const usdcSlot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [user.address, USDC_BALANCE_SLOT]));
  const run = (calls) =>
    client.request({
      method: "eth_simulateV1",
      params: [
        {
          blockStateCalls: [{ stateOverrides: { [HELPER]: { code: runtime, stateDiff: { ["0x" + "0".repeat(64)]: "0x" + "1".padStart(64, "0") } }, [USDC]: { stateDiff: { [usdcSlot]: pad(toHex(1_000_000_000n)) } } }, calls }],
          validation: false,
        },
        "latest",
      ],
    });

  let fails = 0;
  const expect = (ok, msg) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
    if (!ok) fails++;
  };

  // A
  const [a] = await run([...setup, call(user.address, USDC, erc20("balanceOf", [user.address])), call(user.address, HELPER, sellData), ...checks]);
  const bad = a.calls.slice(0, setup.length).findIndex((c) => c.status !== "0x1");
  if (bad !== -1) {
    console.log(`setup step ${bad} failed (${bad === 0 ? "USDC approve" : `buy ${legs[bad - 1].s}`}):`, a.calls[bad].error?.message ?? a.calls[bad].returnData);
    process.exit(1);
  }
  const usdcBefore = BigInt(a.calls[setup.length].returnData);
  const sellRes = a.calls[setup.length + 1];
  expect(sellRes.status === "0x1", `A. one signature + one tx sells all ${legs.length} stocks (gas ${BigInt(sellRes.gasUsed)})`);
  if (sellRes.status === "0x1") {
    const out = decodeFunctionResult({ abi, functionName: "sell", data: sellRes.returnData });
    const after = a.calls.slice(setup.length + 2).map((c) => BigInt(c.returnData));
    expect(after[0] - usdcBefore === out && out > 0n, `A. ${Number(out) / 1e6} USDC landed in the test wallet`);
    expect(after.slice(1, 1 + legs.length).every((x) => x === 0n), "A. BasketSell holds no stock afterwards");
    expect(after.slice(1 + legs.length).every((x) => x === 0n), "A. BasketSell leaves no router allowance");
  } else console.log("   revert data:", sellRes.returnData, sellRes.error?.message ?? "");

  // B
  const [b] = await run([...setup, call(ATTACKER, HELPER, sellData)]);
  expect(b.calls.at(-1).status === "0x0", "B. someone else submitting the signature is refused");

  // C
  const [c] = await run([...setup, call(user.address, HELPER, sellData), call(user.address, HELPER, sellData)]);
  expect(c.calls.at(-2).status === "0x1" && c.calls.at(-1).status === "0x0", "C. the same signature can't be used twice");

  console.log(fails ? `\n${fails} check(s) failed` : "\nAll checks passed");
  process.exit(fails ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
