#!/usr/bin/env node
/**
 * Dry-run LoanGuardV2 against live Base mainnet state, without deploying or spending anything.
 *
 *   npm run guard2:build   # compiles contracts/LoanGuardV2.sol into build/
 *   npm run guard2:sim     # simulates with eth_simulateV1
 *
 * Takes a real Aave V4 borrower (read-only), gives them a test USDC reserve via a state override, and runs:
 *   A. Normal trigger: trigger above their health. A keeper protects them and earns the capped bounty.
 *   B. Weekend drift: trigger below their health, so v1 would sit idle. The NVDAc NAV feed is overridden to read
 *      20% above the pool's price, at a Saturday timestamp. protect() must fire early, from the pool TWAP.
 *   C. Control: same as B with the real feed (no drift). protect() must refuse.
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
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const FACTORY = "0x9cb220581b91b0c83223012fe69688b92ad07a76"; // Slipstream factory behind the router we swap through
const NVDA = "0xb20000000000000000000078ee7ce2fE4908108C";
const NVDA_FEED = "0x04689a41629776563E6822F76f2e57D148d28513";
const USER = process.argv[2] || "0x9e3787f9f7f0fF7Eea9e36628BecA431B61AE647"; // a live borrower with NVDAc collateral
const DEPLOYER = "0x00000000000000000000000000000000000d3910";
const KEEPER = "0x0000000000000000000000000000000000000Bee";
const MOCK_FEED = "0x00000000000000000000000000000000000FeED0"; // a test feed at a fresh address (Aave keeps its real one)
// contracts/test/MockFeed.sol runtime (solc 0.8.24, optimizer 200): answer = storage slot 0, 8 decimals.
const MOCK_FEED_RUNTIME =
  "0x6080604052348015600e575f80fd5b5060043610603a575f3560e01c8063313ce56714603e57806385bb7d69146052578063feaf968c146066575b5f80fd5b604051600881526020015b60405180910390f35b60595f5481565b6040519081526020016049565b5f546040805160018082526020820193909352429181018290526060810191909152608081019190915260a001604956fea26469706673582212203f0190fe502daafbae19e8500b2c17e755b10813e1df146aba0b604dd08d131e64736f6c63430008180033";

const bin = "0x" + readFileSync("build/contracts_LoanGuardV2_sol_LoanGuardV2.bin", "utf8").trim();

// ---- tiny ABI helpers (static types + one dynamic array of (address,address))
const sel = (sig) => "0x" + keccakHex(Buffer.from(sig)).slice(0, 8);
const w = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const a = (addr) => addr.toLowerCase().replace("0x", "").padStart(64, "0");
const enc = (sig, ...words) => sel(sig) + words.join("");
const words = (hex) => (hex.replace("0x", "").match(/.{64}/g) || []).map((x) => BigInt("0x" + x));
const addrOf = (word) => "0x" + word.toString(16).padStart(40, "0");

async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
const ethCall = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);

// GUARD address = CREATE(DEPLOYER, nonce 0) = keccak(rlp([deployer, 0x80]))[12:]
const rlp = Buffer.from("d694" + DEPLOYER.slice(2) + "80", "hex");
const GUARD = "0x" + keccakHex(rlp).slice(24);

// ---- live state
const acct = words(await ethCall(SPOKE, enc("getUserAccountData(address)", a(USER))));
const hf = Number(acct[2]) / 1e18;
if (acct[4] === 0n) throw new Error("That address has no USDC debt on the Spoke. Pass a borrower address.");
console.log(`User ${USER}: health ${hf.toFixed(4)}`);

let pool, poolUsdc = -1n;
for (const ts of [1, 10, 50, 100, 200, 2000]) {
  const p = addrOf(words(await ethCall(FACTORY, enc("getPool(address,address,int24)", a(NVDA), a(USDC), w(ts))))[0]);
  if (/^0x0+$/.test(p)) continue;
  const bal = words(await ethCall(USDC, enc("balanceOf(address)", a(p))))[0];
  if (bal > poolUsdc) [pool, poolUsdc] = [p, bal];
}
if (!pool) throw new Error("No NVDAc/USDC pool found");
const slot0 = words(await ethCall(pool, enc("slot0()")));
console.log(`NVDAc pool ${pool}: ${(Number(poolUsdc) / 1e6).toFixed(0)} USDC, observation cardinality ${slot0[3]}`);
const nav = words(await ethCall(NVDA_FEED, enc("latestRoundData()")))[1];
const fd = Number(words(await ethCall(NVDA_FEED, enc("decimals()")))[0]);
const nav8 = fd >= 8 ? nav / 10n ** BigInt(fd - 8) : nav * 10n ** BigInt(8 - fd);
console.log(`NVDAc NAV $${(Number(nav8) / 1e8).toFixed(2)}`);

// Saturday 12:00 UTC after the latest block, inside the weekend window.
const head = await rpc("eth_getBlockByNumber", ["latest", false]);
const now = Number(head.timestamp);
const day = Math.floor(now / 86400);
const sat = (day + ((6 - ((day + 4) % 7) + 7) % 7)) * 86400 + 12 * 3600;
const satTs = sat > now ? sat : sat + 7 * 86400;

const RESERVE = 10n ** 13n; // 10M test USDC
const balSlot = "0x" + keccakHex(Buffer.from(a(USER) + w(9), "hex")); // FiatToken balances mapping is slot 9
const hf18 = (x) => BigInt(Math.round(x * 1e4)) * 10n ** 14n;
const watchArg = (drift, feed) => [w(5 * 32), w(drift), w(1), a(pool), a(feed)]; // offset to list (5 head words), drift, len, item

async function run(name, { trigger, target, drift, feedOverride }) {
  const calls = [
    { from: DEPLOYER, data: bin },
    { from: USER, to: SPOKE, data: enc("setUserPositionManager(address,bool)", a(GIVER), w(1)) },
    {
      from: USER,
      to: GUARD,
      data: enc("configureFull(uint256,uint256,uint256,(address,address)[],uint256)", w(trigger), w(target), w(0), ...watchArg(drift, feedOverride ? MOCK_FEED : NVDA_FEED)),
    },
    { from: USER, to: USDC, data: enc("approve(address,uint256)", a(GUARD), w(RESERVE)) },
    { from: USER, to: GUARD, data: enc("fund(uint256)", w(RESERVE)) },
    { from: KEEPER, to: GUARD, data: enc("check(address)", a(USER)) },
    { from: KEEPER, to: GUARD, data: enc("weekendDrift(address)", a(USER)) },
    { from: KEEPER, to: GUARD, data: enc("protect(address)", a(USER)) },
    { from: KEEPER, to: SPOKE, data: enc("getUserAccountData(address)", a(USER)) },
    { from: KEEPER, to: GUARD, data: enc("guards(address)", a(USER)) },
    { from: KEEPER, to: USDC, data: enc("balanceOf(address)", a(KEEPER)) },
    { from: KEEPER, to: GUARD, data: enc("protect(address)", a(USER)) },
  ];
  const stateOverrides = { [USDC]: { stateDiff: { [balSlot]: "0x" + w(RESERVE) } } };
  if (feedOverride) stateOverrides[MOCK_FEED] = { code: MOCK_FEED_RUNTIME, stateDiff: { ["0x" + w(0)]: "0x" + w(feedOverride) } };
  const [block] = await rpc("eth_simulateV1", [
    { blockStateCalls: [{ blockOverrides: { time: "0x" + satTs.toString(16) }, stateOverrides, calls }], validation: false },
    "latest",
  ]);
  const r = block.calls;
  const ok = (i) => r[i].status === "0x1";
  const labels = ["deploy", "approve Giver", "configureFull", "approve USDC", "fund", "check", "weekendDrift", "protect", "account after", "guard state", "keeper USDC", "protect again"];
  console.log(`\n${name}`);
  r.forEach((c, i) => console.log(`  ${ok(i) ? "ok " : "REV"} ${labels[i]}${c.error ? `  (${c.error.message})` : ""}`));
  const chk = ok(5) ? words(r[5].returnData) : [];
  const drf = ok(6) ? words(r[6].returnData) : [];
  const repaid = ok(7) ? words(r[7].returnData)[0] : 0n;
  const after = ok(8) ? words(r[8].returnData) : [];
  const g = ok(9) ? words(r[9].returnData) : [];
  const bounty = ok(10) ? words(r[10].returnData)[0] : 0n;
  console.log(`  check: needed=${chk[0] === 1n} drift=${drf[0] ?? "?"} bps`);
  if (repaid) {
    console.log(`  repaid ${(Number(repaid) / 1e6).toFixed(2)} USDC, keeper bounty ${(Number(bounty) / 1e6).toFixed(4)} USDC`);
    console.log(`  health ${hf.toFixed(4)} -> ${(Number(after[2]) / 1e18).toFixed(4)}`);
    console.log(`  reserve charged ${(Number(RESERVE - g[0]) / 1e6).toFixed(4)} USDC`);
  }
  return { ok, chk, drf, repaid, after, g, bounty };
}

// A: normal trigger + bounty
const A = await run("A. Normal trigger, keeper bounty", { trigger: hf18(hf + 0.2), target: hf18(hf + 0.3), drift: 500 });
const expBounty = (x) => { const b = (x * 50n) / 10000n; return b > 500000n ? 500000n : b; };
const passA = A.ok(7) && !A.ok(11) && A.bounty === expBounty(A.repaid) && RESERVE - A.g[0] === A.repaid + A.bounty;

// B: drift fires below the normal trigger
const lowT = Math.max(1.02, Math.floor((hf - 0.2) * 100) / 100);
const tgt = Math.max(lowT + 0.01, Math.floor((hf - 0.01) * 100) / 100);
const B = await run("B. Weekend drift (feed 20% over pool)", { trigger: hf18(lowT), target: hf18(tgt), drift: 500, feedOverride: (nav8 * 12n) / 10n });
const passB = B.ok(7) && B.drf[0] >= 500n && Number(B.after[2]) / 1e18 > hf;

// C: control, no drift
const C = await run("C. Control (real feed, no drift)", { trigger: hf18(lowT), target: hf18(tgt), drift: 500 });
const passC = !C.ok(7) && C.chk[0] === 0n;

console.log(`\nA ${passA ? "PASS" : "FAIL"}  B ${passB ? "PASS" : "FAIL"}  C ${passC ? "PASS" : "FAIL"}`);
process.exit(passA && passB && passC ? 0 : 1);
