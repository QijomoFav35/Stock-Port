#!/usr/bin/env node
/**
 * Dry-run WeekendStop against live Base mainnet state, without deploying or spending anything.
 *
 *   npm run stop:build   # compiles contracts/WeekendStop.sol into build/
 *   npm run stop:sim     # simulates with eth_simulateV1
 *
 * Takes a real Aave V4 borrower with NVDAc collateral (read-only), does the one-time setup as that user
 * (position managers + Taker withdraw allowance + setStop), and runs at a Saturday timestamp:
 *   A. Floor above their projected health: a keeper calls stop(). Stock is sold, debt repaid, health goes up,
 *      the bounty is capped, the contract keeps nothing, and a second call right away is refused (TooSoon).
 *      First call of an episode sells about half of what is needed.
 *   B. Floor below their projected health: stop() refuses (Safe).
 *   C. Same as A on a Wednesday: stop() refuses (MarketOpen).
 *   D. Same as A without the Taker allowance: stop() refuses and nothing moves.
 * Uses BASE_RPC_URL if set (needs eth_simulateV1), else mainnet.base.org. No dependencies beyond a keccak lib.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let keccakHex;
{
  // viem is already a dependency; the old @noble/js-sha3 require paths broke on newer installs.
  const { keccak256: vk, stringToBytes } = await import("viem");
  keccakHex = (bytes) => vk(typeof bytes === "string" ? stringToBytes(bytes) : new Uint8Array(bytes)).slice(2);
}

const RPC = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const SPOKE = "0x17905Db0e4A3514467539956c084180616AE7B8D";
const GIVER = "0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08";
const TAKER = "0x8481204E528735aF2F3391AD98f36E757A56D695";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const NVDA = "0xb20000000000000000000078ee7ce2fE4908108C";
const NVDA_RESERVE = 5;
const USER = process.argv[2] || "0x9e3787f9f7f0fF7Eea9e36628BecA431B61AE647"; // a live borrower with NVDAc collateral
const DEPLOYER = "0x00000000000000000000000000000000000d3910";
const KEEPER = "0x0000000000000000000000000000000000000Bee";

const bin = "0x" + readFileSync("build/contracts_WeekendStop_sol_WeekendStop.bin", "utf8").trim();

const sel = (sig) => "0x" + keccakHex(Buffer.from(sig)).slice(0, 8);
const w = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const a = (addr) => addr.toLowerCase().replace("0x", "").padStart(64, "0");
const enc = (sig, ...words) => sel(sig) + words.join("");
const words = (hex) => (hex.replace("0x", "").match(/.{64}/g) || []).map((x) => BigInt("0x" + x));

async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
const ethCall = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);

const rlp = Buffer.from("d694" + DEPLOYER.slice(2) + "80", "hex");
const STOP = "0x" + keccakHex(rlp).slice(24);

// Custom errors, to print reverts by name.
const ERRORS = Object.fromEntries(
  ["BadConfig()", "NotSet()", "MarketOpen()", "Safe(uint256,uint256)", "GuardFirst()", "TooSoon()", "CorporateAction()", "StaleFeed()", "NoPrice()", "NothingToSell()", "ManagerNotApproved()", "NoPool()", "NotImproved()", "TransferFailed()", "Reentrancy()"].map((e) => [sel(e), e]),
);
const why = (c) => (c.error ? ERRORS[(c.error.data || c.returnData || "").slice(0, 10)] || c.error.message : "");

const acct = words(await ethCall(SPOKE, enc("getUserAccountData(address)", a(USER))));
const hf = Number(acct[2]) / 1e18;
if (acct[4] === 0n) throw new Error("That address has no USDC debt on the Spoke. Pass a borrower address.");
const supplied = words(await ethCall(SPOKE, enc("getUserSuppliedAssets(uint256,address)", w(NVDA_RESERVE), a(USER))))[0];
if (supplied === 0n) throw new Error("That address has no NVDAc supplied. Pass an NVDAc borrower.");
console.log(`User ${USER}: health ${hf.toFixed(4)}, NVDAc supplied ${(Number(supplied) / 1e8).toFixed(4)}`);

const head = await rpc("eth_getBlockByNumber", ["latest", false]);
const now = Number(head.timestamp);
const dayNum = Math.floor(now / 86400);
const nextDow = (dow, hour) => {
  const d = dayNum + ((dow - ((dayNum + 4) % 7) + 7) % 7);
  const t = d * 86400 + hour * 3600;
  return t > now ? t : t + 7 * 86400;
};
// If it's already the weekend (markets shut until Monday 01:00 UTC), test an hour from now: jumping to NEXT Saturday
// would age the real NAV feeds past MAX_FEED_AGE (4 days) and every test would fail with StaleFeed.
const dowNow = (dayNum + 4) % 7; // 0 = Sunday
const hourNow = Math.floor((now % 86400) / 3600);
const weekendNow = dowNow === 6 || (dowNow === 0) || (dowNow === 5 && hourNow >= 21) || (dowNow === 1 && hourNow < 1);
const SAT = weekendNow && !(dowNow === 1) ? now + 3600 : nextDow(6, 12);
const WED = nextDow(3, 15);
const hf18 = (x) => BigInt(Math.round(x * 1e4)) * 10n ** 14n;

async function run(name, { floor, target, time, allowance = 10n ** 30n }) {
  const calls = [
    { from: DEPLOYER, data: bin },
    { from: USER, to: SPOKE, data: enc("setUserPositionManager(address,bool)", a(TAKER), w(1)) },
    { from: USER, to: SPOKE, data: enc("setUserPositionManager(address,bool)", a(GIVER), w(1)) },
    { from: USER, to: TAKER, data: enc("approveWithdraw(address,uint256,address,uint256)", a(SPOKE), w(NVDA_RESERVE), a(STOP), w(allowance)) },
    { from: USER, to: STOP, data: enc("setStop(address,uint256,uint256,uint256)", a(NVDA), w(floor), w(target), w(300)) },
    { from: KEEPER, to: STOP, data: enc("preview(address)", a(USER)) },
    { from: KEEPER, to: SPOKE, data: enc("getUserTotalDebt(uint256,address)", w(7), a(USER)) },
    { from: KEEPER, to: STOP, data: enc("stop(address)", a(USER)) },
    { from: KEEPER, to: SPOKE, data: enc("getUserAccountData(address)", a(USER)) },
    { from: KEEPER, to: SPOKE, data: enc("getUserTotalDebt(uint256,address)", w(7), a(USER)) },
    { from: KEEPER, to: SPOKE, data: enc("getUserSuppliedAssets(uint256,address)", w(NVDA_RESERVE), a(USER)) },
    { from: KEEPER, to: USDC, data: enc("balanceOf(address)", a(KEEPER)) },
    { from: KEEPER, to: USDC, data: enc("balanceOf(address)", a(STOP)) },
    { from: KEEPER, to: NVDA, data: enc("balanceOf(address)", a(STOP)) },
    { from: KEEPER, to: STOP, data: enc("stop(address)", a(USER)) },
  ];
  const [block] = await rpc("eth_simulateV1", [
    { blockStateCalls: [{ blockOverrides: { time: "0x" + time.toString(16) }, calls }], validation: false },
    "latest",
  ]);
  const r = block.calls;
  const ok = (i) => r[i].status === "0x1";
  const labels = ["deploy", "Taker manager", "Giver manager", "Taker withdraw allowance", "setStop", "preview", "debt before", "stop", "account after", "debt after", "NVDAc after", "keeper USDC", "stop USDC left", "stop NVDAc left", "stop again"];
  console.log(`\n${name}`);
  r.forEach((c, i) => console.log(`  ${ok(i) ? "ok " : "REV"} ${labels[i]}${c.status !== "0x1" ? `  (${why(c)})` : ""}`));
  const pv = ok(5) ? words(r[5].returnData) : [];
  const g = (i) => (ok(i) ? words(r[i].returnData) : []);
  const res = {
    ok,
    r,
    ready: pv[0] === 1n,
    projected: Number(pv[1] ?? 0n) / 1e18,
    sellUsd: Number(pv[3] ?? 0n) / 1e8,
    twap: Number(pv[4] ?? 0n) / 1e8,
    nav: Number(pv[5] ?? 0n) / 1e8,
    debtBefore: g(6)[0] ?? 0n,
    healthAfter: Number(g(8)[2] ?? 0n) / 1e18,
    debtAfter: g(9)[0] ?? 0n,
    nvdaAfter: g(10)[0] ?? 0n,
    bounty: g(11)[0] ?? 0n,
    leftUsdc: g(12)[0] ?? 1n,
    leftNvda: g(13)[0] ?? 1n,
  };
  console.log(`  preview: ready=${res.ready} projected=${res.projected.toFixed(4)} sell=$${res.sellUsd.toFixed(2)} twap=$${res.twap.toFixed(2)} nav=$${res.nav.toFixed(2)}`);
  if (ok(7)) {
    console.log(`  sold ${(Number(supplied - res.nvdaAfter) / 1e8).toFixed(6)} NVDAc, debt ${(Number(res.debtBefore) / 1e6).toFixed(2)} -> ${(Number(res.debtAfter) / 1e6).toFixed(2)} USDC`);
    console.log(`  health ${hf.toFixed(4)} -> ${res.healthAfter.toFixed(4)}, keeper bounty ${(Number(res.bounty) / 1e6).toFixed(4)} USDC, left in contract ${res.leftUsdc} USDC / ${res.leftNvda} NVDAc`);
  }
  return res;
}

// A: fires (floor above projected health), first step sells about half, second call refused (TooSoon).
const A = await run("A. Saturday, floor above projected health", { floor: hf18(hf + 0.3), target: hf18(hf + 0.6), time: SAT });
const passA =
  A.ok(7) && A.debtAfter < A.debtBefore && A.healthAfter > hf && A.bounty > 0n && A.bounty <= 500000n &&
  A.leftUsdc === 0n && A.leftNvda === 0n && !A.ok(14) && why(A.r[14]) === "TooSoon()";

// B: refuses (floor below projected health).
const lowF = Math.max(1.1, Math.floor((hf - 0.3) * 100) / 100);
const B = await run("B. Saturday, floor below projected health", { floor: hf18(lowF), target: hf18(lowF + 0.2), time: SAT });
const passB = !B.ok(7) && why(B.r[7]).startsWith("Safe(");

// C: refuses on a weekday.
const C = await run("C. Wednesday, floor above health", { floor: hf18(hf + 0.3), target: hf18(hf + 0.6), time: WED });
const passC = !C.ok(7) && why(C.r[7]) === "MarketOpen()";

// D: refuses without the user's Taker allowance.
const D = await run("D. Saturday, no withdraw allowance", { floor: hf18(hf + 0.3), target: hf18(hf + 0.6), time: SAT, allowance: 0n });
const passD = !D.ok(7);

console.log(`\nA ${passA ? "PASS" : "FAIL"}  B ${passB ? "PASS" : "FAIL"}  C ${passC ? "PASS" : "FAIL"}  D ${passD ? "PASS" : "FAIL"}`);
process.exit(passA && passB && passC && passD ? 0 : 1);
