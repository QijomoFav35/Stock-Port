#!/usr/bin/env node
/**
 * Dry-run StockLoopV2 and WeekendStopV2 on live Base state for every stock Aave accepts. Nothing is deployed or spent.
 *
 *   npm run v2:build   # compiles both contracts into build/
 *   npm run v2:sim
 *
 * Loop: a fresh wallet with $100 loops $20 at 1.2x, 1.5x, 1.7x, 1.9x and 2x on each stock, then closes. The contract must keep nothing.
 * Stop: a borrower on each stock turns the stop on, the clock moves to the next market closure, a keeper calls stop().
 * Refusals: USDC, a stock Aave doesn't list, leverage outside 1.1x to 2x, a stranger, a safe loan, an open market, no allowance.
 * Needs an RPC with eth_simulateV1 (BASE_RPC_URL, else mainnet.base.org).
 */
import { readFileSync } from "node:fs";
import { createPublicClient, decodeErrorResult, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, erc20Abi, getContractAddress, http, keccak256, pad, parseAbi, toHex } from "viem";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const client = createPublicClient({ chain: base, transport: http(RPC, { retryCount: 6, retryDelay: 800 }) });
const SPOKE = "0x17905Db0e4A3514467539956c084180616AE7B8D";
const GIVER = "0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08";
const TAKER = "0x8481204E528735aF2F3391AD98f36E757A56D695";
const CONFIG = "0xe90F830bEe4b190B4910e146908437075b0BDaaF";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const INTC = "0xB2000000000000000000004AFF16039bA04bdFBc"; // a Coinbase stock Aave doesn't list
const FEE = "0x000000000000000000000000000000000000fee1";
const DEPLOYER = "0x00000000000000000000000000000000000d3910";
const USER = "0x00000000000000000000000000000000000a11ce";
const KEEPER = "0x0000000000000000000000000000000000000bee";
const M = 1_000_000n;
const BIG = 10n ** 30n;

const art = (n) => ({
  bin: "0x" + readFileSync(`build/contracts_${n}_sol_${n}.bin`, "utf8").trim(),
  abi: JSON.parse(readFileSync(`build/contracts_${n}_sol_${n}.abi`, "utf8")),
});
const loopArt = art("StockLoopV2");
const stopArt = art("WeekendStopV2");
const LOOP = getContractAddress({ from: DEPLOYER, nonce: 0n });
const STOP = getContractAddress({ from: DEPLOYER, nonce: 1n });
const spoke = parseAbi([
  "function getReserveCount() view returns (uint256)",
  "function getReserve(uint256) view returns (address,uint256,uint256,uint256,uint256,uint256,uint256)",
  "function setUserPositionManager(address,bool)",
  "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256,uint256)",
  "function getUserTotalDebt(uint256,address) view returns (uint256)",
  "function getUserSuppliedAssets(uint256,address) view returns (uint256)",
]);
const taker = parseAbi(["function approveBorrow(address,uint256,address,uint256)", "function approveWithdraw(address,uint256,address,uint256)"]);
const config = parseAbi(["function setCanSetUsingAsCollateralPermission(address,address,bool)"]);
const call = (from, to, abi, functionName, args = []) => ({ from, to, data: encodeFunctionData({ abi, functionName, args }), abi, functionName });
const deploys = [
  { from: DEPLOYER, data: loopArt.bin + encodeAbiParameters([{ type: "address" }], [FEE]).slice(2) },
  { from: DEPLOYER, data: stopArt.bin },
];
const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [USER, 9n]));
const funded = { [USDC]: { stateDiff: { [slot]: pad(toHex(100n * M)) } } };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function sim(blocks) {
  const blockStateCalls = blocks.map((b, i) => ({
    ...(i === 0 ? { stateOverrides: funded } : {}),
    ...(b.time ? { blockOverrides: { time: toHex(b.time) } } : {}),
    calls: b.calls.map(({ from, to, data }) => ({ from, to, data })),
  }));
  let res;
  for (let i = 0; ; i++) {
    try {
      res = await client.request({ method: "eth_simulateV1", params: [{ blockStateCalls, validation: false }, "latest"] });
      break;
    } catch (e) {
      if (i > 5) throw e;
      await wait(1500 * (i + 1));
    }
  }
  return res.map((b, bi) =>
    b.calls.map((r, ci) => {
      const c = blocks[bi].calls[ci];
      const ok = r.status === "0x1";
      if (!ok) {
        const data = r.error?.data ?? r.returnData;
        let why = r.error?.message ?? "reverted";
        for (const abi of [loopArt.abi, stopArt.abi]) {
          try {
            why = decodeErrorResult({ abi, data }).errorName;
            break;
          } catch {}
        }
        return { ok, why, gas: Number(r.gasUsed) };
      }
      return { ok, gas: Number(r.gasUsed), value: c.abi && r.returnData !== "0x" ? decodeFunctionResult({ abi: c.abi, functionName: c.functionName, data: r.returnData }) : undefined };
    }),
  );
}

let bad = 0;
const check = (ok, text) => {
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${text}`);
};

const setup = (id) => [
  call(USER, SPOKE, spoke, "setUserPositionManager", [GIVER, true]),
  call(USER, SPOKE, spoke, "setUserPositionManager", [TAKER, true]),
  call(USER, SPOKE, spoke, "setUserPositionManager", [CONFIG, true]),
  call(USER, CONFIG, config, "setCanSetUsingAsCollateralPermission", [SPOKE, LOOP, true]),
  call(USER, USDC, erc20Abi, "approve", [LOOP, 100n * M]),
  call(USER, TAKER, taker, "approveBorrow", [SPOKE, 7n, LOOP, 100n * M]),
  call(USER, TAKER, taker, "approveWithdraw", [SPOKE, id, LOOP, BIG]),
];
const loop = (stock, lev, from = USER) => call(from, LOOP, loopArt.abi, "loop", [stock, 20n * M, lev, 100n, []]);
const health = call(USER, SPOKE, spoke, "getUserAccountData", [USER]);
const debt = call(USER, SPOKE, spoke, "getUserTotalDebt", [7n, USER]);
const bal = (token, who) => call(USER, token, erc20Abi, "balanceOf", [who]);

const count = await client.readContract({ address: SPOKE, abi: spoke, functionName: "getReserveCount" });
const stocks = [];
for (let i = 0n; i < count; i++) {
  if (i === 7n) continue;
  const [token] = await client.readContract({ address: SPOKE, abi: spoke, functionName: "getReserve", args: [i] });
  stocks.push({ id: i, token, symbol: await client.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }) });
}
console.log(`Aave lists ${stocks.length} stocks\n`);

const only = process.argv[2]; // "loop", "stop" or "refuse" runs one part
if (!only || only === "loop") {
  const [[, , now, floor]] = await sim([{ calls: [...deploys, call(USER, LOOP, loopArt.abi, "isWeekendWindow", [BigInt(Math.floor(Date.now() / 1000))]), call(USER, LOOP, loopArt.abi, "minHealthNow")] }]);
  console.log(`LOOP (market ${now.value ? "closed" : "open"}, health floor ${Number(floor.value) / 1e18})`);
  for (const s of stocks) {
    const out = [];
    let clean = true;
    let went = 0;
    for (const lev of [12_000n, 15_000n, 17_000n, 19_000n, 20_000n]) {
      const [r] = await sim([
        { calls: [...deploys, ...setup(s.id), loop(s.token, lev), health, debt, call(USER, LOOP, loopArt.abi, "close", [s.token, 100n, []]), debt, bal(USDC, LOOP), bal(s.token, LOOP), bal(USDC, USER), bal(s.token, USER)] },
      ]);
      const [l, h, d, c, d2, u, t] = r.slice(9);
      const name = `${Number(lev) / 10_000}x`;
      if (!l.ok) {
        out.push(`${name} ${l.why}`);
        if (l.why !== "HealthTooLow" && l.why !== "TooMuchLeverage") clean = false;
        continue;
      }
      went++;
      out.push(`${name} health ${(Number(h.value[2]) / 1e18).toFixed(2)}`);
      const target = (20n * M * (lev - 10_000n)) / 10_000n;
      if (d.value < target || d.value > target + 10n || !c.ok || d2.value !== 0n || u.value !== 0n || t.value !== 0n) {
        clean = false;
        out.push(`(close ${c.ok ? "ok" : c.why}, debt left ${d2.value}, kept ${u.value}/${t.value})`);
      }
    }
    check(clean && went > 0, `${s.symbol.padEnd(7)} ${out.join(" · ")}`);
  }
}

if (!only || only === "stop") {
  console.log("\nSTOP");
  // First closure hour the contract's own clock sees from now (past the first 30 minutes of it).
  const t0 = Math.floor(Date.now() / 1000);
  const hours = Array.from({ length: 24 * 7 }, (_, i) => BigInt(Math.floor(t0 / 3600) * 3600 + (i + 1) * 3600 + 1800));
  const [clock] = await sim([{ calls: [...deploys, ...hours.map((h) => call(USER, STOP, stopArt.abi, "isWeekendWindow", [h]))] }]);
  const closedAt = hours[clock.slice(2).findIndex((x) => x.value === true)];
  const openAt = hours[clock.slice(2).findIndex((x) => x.value === false)];
  console.log(`closed at ${new Date(Number(closedAt) * 1000).toISOString()}, open at ${new Date(Number(openAt) * 1000).toISOString()}`);
  for (const s of stocks) {
    // 1.9x would be refused on low-limit stocks, so take the highest leverage that opens.
    let res;
    let lev;
    for (lev of [17_000n, 15_000n, 12_000n]) {
      const build = (floor, target) => [
        {
          calls: [
            ...deploys,
            ...setup(s.id),
            loop(s.token, lev),
            call(USER, TAKER, taker, "approveWithdraw", [SPOKE, s.id, STOP, BIG]),
            call(USER, STOP, stopArt.abi, "setStop", [s.token, floor, target, 200n]),
            health,
            debt,
          ],
        },
        {
          time: closedAt,
          calls: [call(KEEPER, STOP, stopArt.abi, "preview", [USER]), call(KEEPER, STOP, stopArt.abi, "stop", [USER]), health, debt, bal(USDC, STOP), bal(s.token, STOP), bal(USDC, KEEPER), call(KEEPER, STOP, stopArt.abi, "stop", [USER])],
        },
      ];
      const [first] = await sim([build(1_400000000000000000n, 1_800000000000000000n)[0]]);
      if (!first[9].ok) continue;
      const h = first[12].value[2];
      const step = 10n ** 17n;
      const floor = (h / step + 2n) * step; // above today's health, so the stop has to act
      res = { h, floor, r: await sim(build(floor, floor + 4n * step)) };
      break;
    }
    if (!res) {
      check(false, `${s.symbol} no loan opened`);
      continue;
    }
    const [a, b] = res.r;
    const [pv, st, h2, d2, u, t, tip, again] = b;
    const ok = a[11].ok && st.ok && h2.value[2] > res.h && d2.value < a[13].value && u.value === 0n && t.value === 0n && tip.value > 0n && tip.value <= 500_000n && !again.ok && again.why === "TooSoon";
    check(
      ok,
      `${s.symbol.padEnd(7)} ${Number(lev) / 10_000}x · ${a[11].ok ? `floor ${Number(res.floor) / 1e18}, at pool price ${(Number(pv.value?.[1] ?? 0n) / 1e18).toFixed(2)}, ${st.ok ? `health ${(Number(res.h) / 1e18).toFixed(2)} to ${(Number(h2.value[2]) / 1e18).toFixed(2)}, debt $${(Number(a[13].value) / 1e6).toFixed(2)} to $${(Number(d2.value) / 1e6).toFixed(2)}` : st.why}` : `setStop ${a[11].why}`}`,
    );
  }
  const s = stocks.find((x) => x.symbol === "PLTRc") ?? stocks[0];
  const at = async (time, floor, allow) => {
    const [, b] = await sim([
      { calls: [...deploys, ...setup(s.id), loop(s.token, 15_000n), ...(allow ? [call(USER, TAKER, taker, "approveWithdraw", [SPOKE, s.id, STOP, BIG])] : []), call(USER, STOP, stopArt.abi, "setStop", [s.token, floor, floor + 4n * 10n ** 17n, 200n])] },
      { time, calls: [call(KEEPER, STOP, stopArt.abi, "stop", [USER])] },
    ]);
    return b[0];
  };
  const safe = await at(closedAt, 13n * 10n ** 17n, true);
  check(!safe.ok && safe.why === "Safe", `safe loan is left alone (${safe.why})`);
  const open = await at(openAt, 20n * 10n ** 17n, true);
  check(!open.ok && open.why === "MarketOpen", `nothing while the market is open (${open.why})`);
  const none = await at(closedAt, 20n * 10n ** 17n, false);
  check(!none.ok, `nothing without the user's allowance (${none.why})`);
}

if (!only || only === "refuse") {
  console.log("\nREFUSALS");
  const nv = stocks.find((x) => x.symbol === "NVDAc");
  const [r] = await sim([
    {
      calls: [
        ...deploys,
        ...setup(nv.id),
        loop(USDC, 15_000n),
        loop(INTC, 15_000n),
        loop(nv.token, 10_500n),
        loop(nv.token, 25_000n),
        call(USER, STOP, stopArt.abi, "setStop", [USDC, 14n * 10n ** 17n, 18n * 10n ** 17n, 200n]),
        call(USER, STOP, stopArt.abi, "setStop", [INTC, 14n * 10n ** 17n, 18n * 10n ** 17n, 200n]),
        loop(nv.token, 15_000n),
        loop(nv.token, 15_000n, KEEPER),
        call(KEEPER, LOOP, loopArt.abi, "close", [nv.token, 100n, []]),
      ],
    },
  ]);
  const x = r.slice(9);
  ["Loop on USDC", "Loop on a stock Aave doesn't list", "Loop at 1.05x", "Loop at 2.5x", "Stop on USDC", "Stop on a stock Aave doesn't list"].forEach((n, i) => check(!x[i].ok, `${n} is refused (${x[i].why})`));
  check(x[6].ok, `control: the same wallet can loop NVDAc (gas ${x[6].gas})`);
  check(!x[7].ok && !x[8].ok, `a stranger can't use that wallet's permissions (${x[7].why}, ${x[8].why})`);
}
console.log(bad ? `\n${bad} FAILED` : "\nAll passed");
process.exit(bad ? 1 : 0);
