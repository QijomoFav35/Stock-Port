#!/usr/bin/env node
/**
 * Dry-run CrewVault + CrewVaultFactory against live Base mainnet state, without deploying or spending anything.
 *
 *   npm run vault:build   # compiles contracts/CrewVault.sol into build/
 *   npm run vault:sim     # simulates with eth_simulateV1 at the next Monday 15:00 UTC (market open)
 *
 * Opens a test crew, opens its vault in one tx with no Safe, drops 5,000 USDC + 0.5 WETH of "fees" in it, and checks:
 * harvestWeth, invest (buys NVDAc/MSFTc within 2% of NAV and supplies on Aave), a starter borrow, the starter
 * 1,000 USDC loan cap, that a stranger can't borrow, and that upgradeToSafe refuses a plain wallet.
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
const CREWS = "0xD321f682c743dEC488361866273f3e42f37Cd80c";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const WETH = "0x4200000000000000000000000000000000000006";
const NVDA = "0xb20000000000000000000078ee7ce2fE4908108C";
const MSFT = "0xB200000000000000000000Ab99cFa739E253872B";
const DEPLOYER = "0x00000000000000000000000000000000000d3911";
const CREATOR = "0x000000000000000000000000000000000000C0de";
const STRANGER = "0x0000000000000000000000000000000000000Bad";

const bin = "0x" + readFileSync("build/contracts_CrewVault_sol_CrewVaultFactory.bin", "utf8").trim();

const sel = (sig) => keccakHex(Buffer.from(sig)).slice(0, 8);
const w = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const a = (addr) => addr.toLowerCase().replace("0x", "").padStart(64, "0");
const str = (s) => { const h = Buffer.from(s).toString("hex"); return w(s.length) + h.padEnd(Math.ceil(h.length / 64) * 64 || 64, "0"); };
const words = (hex) => (hex.replace("0x", "").match(/.{64}/g) || []).map((x) => BigInt("0x" + x));
const create1 = (from, nonce) => "0x" + keccakHex(Buffer.from("d694" + from.slice(2).toLowerCase() + (nonce === 0 ? "80" : nonce.toString(16).padStart(2, "0")), "hex")).slice(24);
const mapSlot = (addr, slot) => "0x" + keccakHex(Buffer.from(a(addr) + w(slot), "hex"));

async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const FACTORY = create1(DEPLOYER, 0);
const VAULT = create1(FACTORY, 1); // contracts start at nonce 1
const slug = "sim-crew-" + Date.now().toString(36);
const crewId = "0x" + keccakHex(Buffer.from(slug));

// createCrew(string slug, string basket)
const createCrew = "0x" + sel("createCrew(string,string)") + w(64) + w(64 + 32 + Math.ceil(slug.length / 32) * 32) + str(slug) + str("big-7");
// create(bytes32 crewId, address[] stocks, uint16[] weights)
const createVault = "0x" + sel("create(bytes32,address[],uint16[])") + crewId.slice(2) + w(96) + w(96 + 32 * 3) + w(2) + a(NVDA) + a(MSFT) + w(2) + w(6000) + w(4000);

const head = await rpc("eth_getBlockByNumber", ["latest", false]);
const now = Number(head.timestamp);
const day = Math.floor(now / 86400);
let mon = (day + ((1 - ((day + 4) % 7) + 7) % 7)) * 86400 + 15 * 3600;
if (mon <= now) mon += 7 * 86400;

const FEES_USDC = 5_000n * 10n ** 6n;
const FEES_WETH = 5n * 10n ** 17n;
const calls = [
  { from: DEPLOYER, data: bin },
  { from: CREATOR, to: CREWS, data: createCrew },
  { from: CREATOR, to: FACTORY, data: createVault },
  { from: STRANGER, to: VAULT, data: "0x" + sel("harvestWeth()") },
  { from: STRANGER, to: VAULT, data: "0x" + sel("invest()") },
  { from: STRANGER, to: VAULT, data: "0x" + sel("position()") },
  { from: CREATOR, to: VAULT, data: "0x" + sel("borrow(uint256,address)") + w(100n * 10n ** 6n) + a(CREATOR) },
  { from: CREATOR, to: VAULT, data: "0x" + sel("borrow(uint256,address)") + w(1_000n * 10n ** 6n) + a(CREATOR) }, // passes the 1,000 cap
  { from: STRANGER, to: VAULT, data: "0x" + sel("borrow(uint256,address)") + w(10n ** 6n) + a(STRANGER) },
  { from: CREATOR, to: VAULT, data: "0x" + sel("upgradeToSafe(address)") + a(STRANGER) },
  { from: STRANGER, to: VAULT, data: "0x" + sel("healthFloor()") },
];
const labels = ["deploy factory", "create crew", "open vault (no Safe)", "harvestWeth", "invest", "position", "starter borrow 100", "borrow past 1,000 cap", "stranger borrow", "upgrade to a wallet", "health floor"];

// Block 1, now: open everything and harvest WETH (the ETH/USD feed must be fresh). Block 2, Monday open: the rest.
const blocks = await rpc("eth_simulateV1", [
  {
    blockStateCalls: [
      {
        stateOverrides: {
          [USDC]: { stateDiff: { [mapSlot(VAULT, 9)]: "0x" + w(FEES_USDC) } }, // FiatToken balances: slot 9
          [WETH]: { stateDiff: { [mapSlot(VAULT, 3)]: "0x" + w(FEES_WETH) } }, // WETH9 balanceOf: slot 3
        },
        calls: calls.slice(0, 4),
      },
      { blockOverrides: { time: "0x" + mon.toString(16) }, calls: calls.slice(4) },
    ],
    validation: false,
  },
  "latest",
]);
const r = [...blocks[0].calls, ...blocks[1].calls];
const ERRORS = Object.fromEntries(["StarterCap()", "NotController()", "NotASafe()", "HealthTooLow(uint256,uint256)", "StaleFeed()", "MarketClosed()", "Insufficient()", "TooSmall()"].map((e) => [sel(e), e]));
const ok = (i) => r[i].status === "0x1";
r.forEach((c, i) => console.log(`${ok(i) ? "ok " : "REV"} ${labels[i]}${c.error ? `  (${ERRORS[(c.error?.data || c.returnData || "").slice(2, 10)] ?? c.error.message})` : ""}`));
const vaultAddr = ok(2) ? "0x" + r[2].returnData.slice(-40) : "?";
console.log(`vault ${vaultAddr} (expected ${VAULT})`);
if (ok(5)) {
  const p = words(r[5].returnData); // offset, debt, health, idleUsdc, idleWeth, then supplied[]
  console.log(`after invest: supplied NVDAc ${p[6]}, MSFTc ${p[7]}, health ${p[2] > 10n ** 30n ? "no debt" : (Number(p[2]) / 1e18).toFixed(2)}, idle USDC ${Number(p[3]) / 1e6}, idle WETH ${p[4]}`);
}
if (ok(10)) console.log(`health floor (starter, market open): ${Number(words(r[10].returnData)[0]) / 1e18}`);

const err = (i) => ERRORS[(r[i].error?.data || r[i].returnData || "").slice(2, 10)];
const pass = [0, 1, 2, 3, 4, 5, 6].every(ok) && err(7) === "StarterCap()" && err(8) === "NotController()" && err(9) === "NotASafe()" && vaultAddr.toLowerCase() === VAULT.toLowerCase();
console.log(pass ? "\nPASS" : "\nFAIL");
process.exit(pass ? 0 : 1);
