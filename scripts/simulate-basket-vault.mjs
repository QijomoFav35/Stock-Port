#!/usr/bin/env node
/**
 * Dry-run BasketVault against live Base mainnet state, without deploying or spending anything.
 *
 *   npm run basketvault:build   # compiles contracts/BasketVault.sol into build/
 *   npm run basketvault:sim     # simulates with eth_simulateV1
 *
 * A fresh test wallet is given USDC inside the simulation (state override, nothing real moves). Then:
 *   A. buy Big 7 ($10 each): one approve + one buy. Every stock is credited to the wallet, the vault keeps no USDC
 *      and no router allowance, and the vault really holds what it credited.
 *   B. sell all 7 from the vault: ONE tx, no approvals. USDC lands in the wallet, credited balances go to 0.
 *   C. a stranger tries to sell or withdraw the wallet's stocks: refused, nothing moves.
 *   D. withdraw half of each stock to the wallet: the stocks arrive in the wallet itself.
 *   E. rotate Big 7 into NVDAc + MSFTc (50/50): ONE tx, no approvals.
 * Uses BASE_RPC_URL if set (needs eth_simulateV1), else mainnet.base.org.
 */
import { readFileSync } from "node:fs";
import {
  createPublicClient,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  http,
  keccak256,
  pad,
  parseAbiItem,
  toHex,
  zeroAddress,
} from "viem";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const GAP_MS = Number(process.env.SIM_GAP_MS || 300);
let nextAt = 0;
const paced = async (...args) => {
  const wait = Math.max(0, nextAt - Date.now());
  nextAt = Math.max(Date.now(), nextAt) + GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return fetch(...args);
};
const client = createPublicClient({ chain: base, transport: http(RPC, { fetchFn: paced, retryCount: 8, retryDelay: 1500 }) });

const ROUTER = "0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const VAULT = "0x0000000000000000000000000000000000Ba5Ee7";
const USER = "0x00000000000000000000000000000000000A11ce";
const STRANGER = "0x0000000000000000000000000000000000000bad";
const STOCKS = {
  AAPLc: "0xb200000000000000000000C2e324d24d7eEcd1fb",
  MSFTc: "0xB200000000000000000000Ab99cFa739E253872B",
  GOOGLc: "0xb2000000000000000000002D0BA3164cc74f58B7",
  AMZNc: "0xb200000000000000000000d9192b6B456483C2E8",
  METAc: "0xb2000000000000000000008bC8786B856E61707C",
  NVDAc: "0xb20000000000000000000078ee7ce2fE4908108C",
  TSLAc: "0xb2000000000000000000001e800a7f5189430cD0",
};
const PER_STOCK = 10_000_000n; // $10 of each
const USDC_BALANCE_SLOT = 9n; // FiatTokenV2_2 balanceAndBlacklistStates mapping

const creation = "0x" + readFileSync("build/contracts_BasketVault_sol_BasketVault.bin", "utf8").trim();
const abi = JSON.parse(readFileSync("build/contracts_BasketVault_sol_BasketVault.abi", "utf8"));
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
    if (!best || usdc > best.usdc) best = { ts, usdc };
  }
  if (!best) throw new Error(`no Aerodrome USDC pool for ${token}`);
  return best;
}

const call = (from, to, data) => ({ from, to, data });
const erc20 = (fn, args) => encodeFunctionData({ abi: erc20Abi, functionName: fn, args });
const vault = (fn, args) => encodeFunctionData({ abi, functionName: fn, args });
const noPermit = { value: 0n, deadline: 0n, v: 0, r: pad("0x0"), s: pad("0x0") };

let fails = 0;
const expect = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) fails++;
};

async function main() {
  const { data: runtime } = await client.call({ data: creation });
  if (!runtime || runtime === "0x") throw new Error("could not build runtime code: run npm run basketvault:build first");
  const block = await client.getBlockNumber();
  console.log(`RPC ${RPC}\nblock ${block}`);

  const legs = [];
  for (const [s, a] of Object.entries(STOCKS)) {
    const token = getAddress(a);
    const p = await deepestTickSpacing(token);
    legs.push({ s, token, ts: p.ts });
    console.log(`${s.padEnd(7)} pool ts=${p.ts} usdc=${Number(p.usdc) / 1e6}`);
  }
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const usdcSlot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [USER, USDC_BALANCE_SLOT]));
  const run = async (calls) => {
    const [r] = await client.request({
      method: "eth_simulateV1",
      params: [
        {
          blockStateCalls: [
            {
              stateOverrides: {
                [VAULT]: { code: runtime, stateDiff: { ["0x" + "0".repeat(63) + "1"]: pad(toHex(1n)) } },
                [USDC]: { stateDiff: { [usdcSlot]: pad(toHex(1_000_000_000n)) } },
              },
              calls,
            },
          ],
          validation: false,
        },
        toHex(block),
      ],
    });
    return r.calls;
  };
  const failed = (c) => c.status !== "0x1";
  const num = (c) => BigInt(c.returnData);

  // The lock is storage slot 1 (slot 0 is the balanceOf mapping): set it to 1 as the constructor would.
  const buyLegs = legs.map((l) => ({ token: l.token, tickSpacing: l.ts, usdcIn: PER_STOCK, minOut: 1n }));
  const buy = [
    call(USER, USDC, erc20("approve", [VAULT, PER_STOCK * BigInt(legs.length)])),
    call(USER, VAULT, vault("buy", [buyLegs, deadline, noPermit])),
  ];
  const credited = legs.map((l) => call(USER, VAULT, vault("balanceOf", [USER, l.token])));
  const held = legs.map((l) => call(USER, l.token, erc20("balanceOf", [VAULT])));

  // A
  const a = await run([...buy, ...credited, ...held, call(USER, USDC, erc20("balanceOf", [VAULT])), call(USER, USDC, erc20("allowance", [VAULT, ROUTER]))]);
  expect(!failed(a[0]) && !failed(a[1]), `A. buy Big 7: approve + buy (gas ${failed(a[1]) ? "-" : BigInt(a[1].gasUsed)})`);
  if (failed(a[1])) {
    console.log("   revert:", a[1].error?.message ?? a[1].returnData);
    process.exit(1);
  }
  const amounts = a.slice(2, 2 + legs.length).map(num);
  const holds = a.slice(2 + legs.length, 2 + 2 * legs.length).map(num);
  expect(amounts.every((x) => x > 0n), `A. all 7 stocks credited to the wallet (${legs.map((l, i) => `${l.s} ${Number(amounts[i]) / 1e8}`).join(", ")})`);
  expect(holds.every((h, i) => h === amounts[i]), "A. the vault really holds exactly what it credited");
  expect(num(a.at(-2)) === 0n && num(a.at(-1)) === 0n, "A. the vault keeps no USDC and no router allowance");

  // B
  const sellLegs = legs.map((l, i) => ({ token: l.token, tickSpacing: l.ts, amount: amounts[i], minUsdc: 1n }));
  const b = await run([
    ...buy,
    call(USER, USDC, erc20("balanceOf", [USER])),
    call(USER, VAULT, vault("sell", [sellLegs, deadline])),
    call(USER, USDC, erc20("balanceOf", [USER])),
    ...credited,
    ...held,
  ]);
  const sellRes = b[3];
  expect(!failed(sellRes), `B. sell all 7 from the vault in ONE tx, no approvals (gas ${failed(sellRes) ? "-" : BigInt(sellRes.gasUsed)})`);
  if (!failed(sellRes)) {
    const out = decodeFunctionResult({ abi, functionName: "sell", data: sellRes.returnData });
    expect(num(b[4]) - num(b[2]) === out && out > 0n, `B. ${Number(out) / 1e6} USDC landed in the wallet`);
    expect(b.slice(5).every((c) => num(c) === 0n), "B. credited balances and vault holdings back to 0");
  } else console.log("   revert:", sellRes.error?.message ?? sellRes.returnData);

  // C
  const c = await run([
    ...buy,
    call(STRANGER, VAULT, vault("sell", [sellLegs, deadline])),
    call(STRANGER, VAULT, vault("withdraw", [legs.map((l) => l.token), amounts])),
    ...credited,
  ]);
  expect(failed(c[2]) && failed(c[3]), "C. a stranger can't sell or withdraw the wallet's stocks");
  expect(c.slice(4).every((x, i) => num(x) === amounts[i]), "C. the wallet's balances are untouched");

  // D
  const halves = amounts.map((x) => x / 2n);
  const d = await run([
    ...buy,
    call(USER, VAULT, vault("withdraw", [legs.map((l) => l.token), halves])),
    ...legs.map((l) => call(USER, l.token, erc20("balanceOf", [USER]))),
    ...credited,
  ]);
  expect(!failed(d[2]), "D. withdraw half of each stock to the wallet");
  expect(d.slice(3, 3 + legs.length).every((x, i) => num(x) === halves[i]), "D. the stocks arrived in the wallet itself");
  expect(d.slice(3 + legs.length).every((x, i) => num(x) === amounts[i] - halves[i]), "D. the rest stays credited in the vault");

  // E
  const nv = legs.find((l) => l.s === "NVDAc");
  const ms = legs.find((l) => l.s === "MSFTc");
  const rotBuys = [
    { token: nv.token, tickSpacing: nv.ts, usdcIn: 5000n, minOut: 1n },
    { token: ms.token, tickSpacing: ms.ts, usdcIn: 5000n, minOut: 1n },
  ];
  const others = legs.filter((l) => l !== nv && l !== ms);
  const e = await run([
    ...buy,
    call(USER, VAULT, vault("rotate", [sellLegs, rotBuys, deadline])),
    call(USER, VAULT, vault("balanceOf", [USER, nv.token])),
    call(USER, VAULT, vault("balanceOf", [USER, ms.token])),
    ...others.map((l) => call(USER, VAULT, vault("balanceOf", [USER, l.token]))),
    call(USER, USDC, erc20("balanceOf", [VAULT])),
  ]);
  expect(!failed(e[2]), `E. rotate Big 7 into NVDAc + MSFTc in ONE tx (gas ${failed(e[2]) ? "-" : BigInt(e[2].gasUsed)})`);
  if (!failed(e[2])) {
    expect(num(e[3]) > 0n && num(e[4]) > 0n, `E. now holds NVDAc ${Number(num(e[3])) / 1e8} and MSFTc ${Number(num(e[4])) / 1e8} in the vault`);
    expect(e.slice(5, 5 + others.length).every((x) => num(x) === 0n), "E. the other 5 stocks were fully sold");
    expect(num(e.at(-1)) === 0n, "E. the vault keeps no USDC");
  } else console.log("   revert:", e[2].error?.message ?? e[2].returnData);

  console.log(fails ? `\n${fails} check(s) failed` : "\nAll checks passed");
  process.exit(fails ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
