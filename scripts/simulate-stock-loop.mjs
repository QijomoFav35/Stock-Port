/**
 * Simulates StockLoop on Base mainnet state with eth_simulateV1 (no deploy, no funds, nothing is sent).
 *
 *   npm run loop:build   # compiles contracts/StockLoop.sol into build/
 *   npm run loop:sim
 *
 * A. Fresh wallet, signatures only: Aave position managers + collateral permission + borrow allowance + USDC permit,
 *    then loop(NVDAc, $10, 1.5x) in ONE transaction, then close() with one withdraw signature in ONE transaction.
 * B. Someone front-runs the signatures: loop() still goes through.
 * C. A stranger can't use the user's allowances (loop for themselves reverts, user's debt unchanged).
 * D. 2x while US markets are closed is refused (health floor 1.50).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
const { keccak256: vk, stringToBytes } = await import("viem");
// Same output as js-sha3's keccak_256: hex without 0x. Strings are hashed as UTF-8, like js-sha3.
const keccak_256 = (x) => vk(typeof x === "string" ? stringToBytes(x) : new Uint8Array(x)).slice(2);

const RPC = process.env.BASE_RPC_URL || "https://mainnet.base.org";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const NVDA = "0xb20000000000000000000078ee7ce2fe4908108c";
const SPOKE = "0x17905db0e4a3514467539956c084180616ae7b8d";
const GIVER = "0x9e81c2fde4e34cab3ab1667ca3c932dbaed95f08";
const TAKER = "0x8481204e528735af2f3391ad98f36e757a56d695";
const CONFIG = "0xe90f830bee4b190b4910e146908437075b0bdaaf";
const CREATE2 = "0x4e59b44847b379578588920ca78fbf26c0b4956c";
const FEE_WALLET = "0x000000000000000000000000000000000000fee1";
const NVDA_RESERVE = 5n;
const USDC_RESERVE = 7n;

const hex = (b) => Buffer.from(b).toString("hex");
const k256 = (h) => keccak_256(Buffer.from(h.replace(/^0x/, ""), "hex"));
const sel = (s) => keccak_256(s).slice(0, 8);
const pad = (x) => BigInt(x).toString(16).padStart(64, "0");
const padA = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
const rpc = async (m, p) => {
  const j = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) }).then((r) => r.json());
  if (j.error) throw new Error(m + " " + JSON.stringify(j.error));
  return j.result;
};
const call = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);

// --- secp256k1 signer (test keys only, generated here) ---
const P = 2n ** 256n - 2n ** 32n - 977n, N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m = P) => ((a % m) + m) % m;
const inv = (a, m = P) => { let [x, y, r0, r1] = [1n, 0n, mod(a, m), m]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [x, y] = [y, x - q * y]; } return mod(x, m); };
const add = (p, q) => { if (!p) return q; if (!q) return p; if (p[0] === q[0] && p[1] !== q[1]) return null; const l = p[0] === q[0] ? mod(3n * p[0] * p[0] * inv(2n * p[1])) : mod((q[1] - p[1]) * inv(q[0] - p[0])); const x = mod(l * l - p[0] - q[0]); return [x, mod(l * (p[0] - x) - p[1])]; };
const mul = (k, p = G) => { let r = null; while (k) { if (k & 1n) r = add(r, p); p = add(p, p); k >>= 1n; } return r; };
function wallet() {
  const priv = BigInt("0x" + hex(crypto.randomBytes(32))) % N;
  const pub = mul(priv);
  const address = "0x" + k256(pad(pub[0]) + pad(pub[1])).slice(24);
  const sign = (h) => {
    const z = BigInt("0x" + h);
    for (;;) {
      const k = BigInt("0x" + hex(crypto.randomBytes(32))) % N; if (!k) continue;
      const R = mul(k); const r = R[0] % N; if (!r) continue;
      let s = mod(inv(k, N) * (z + r * priv), N); let v = 27 + Number(R[1] & 1n);
      if (s > N / 2n) { s = N - s; v = v === 27 ? 28 : 27; }
      return { v, r: pad(r), s: pad(s), bytes: pad(r) + pad(s) + v.toString(16).padStart(2, "0") };
    }
  };
  return { address, sign };
}

// --- EIP-712 builders (typehashes from aave/aave-v4 src/position-manager/libraries/EIP712Hash.sol) ---
const TH_SET_PM = "ba01f7bf3d3674c63670ec4a78b0d56aac1ad6e8c84468920b9e61bfe0b9851a";
const TH_PM_UPDATE = "187dbd227227274b90655fb4011fc21dd749e8966fc040bd91e0b92609202565";
const TH_BORROW = "14236ea048da65ffb52a9b32a2c840f24ab374cc31f65faeb7877d22ceca144e";
const TH_WITHDRAW = "9e6642fd4c06a4c1a5e201f1e41c6b7892fcf06859c796b054c510b80e2a0a3f";
const TH_COLL = "f91d20e8b46551cc1f73f5de65a9636c103bf0c6bdcf78bae18e7e31917bbd3a";
const TH_PERMIT = keccak_256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");
const bytesArg = (b) => pad(b.length / 2) + b + "0".repeat((64 - (b.length % 64)) % 64);
const ds = async (c) => (await call(c, "0x" + sel("DOMAIN_SEPARATOR()"))).slice(2);
const keyedNonce = async (c, owner) => BigInt(await call(c, "0x" + sel("nonces(address,uint192)") + padA(owner) + pad(0)));
const DL = BigInt(Math.floor(Date.now() / 1000) + 3600);

async function pmAuth(w, managers) {
  const nonce = await keyedNonce(SPOKE, w.address);
  const upd = managers.map((m) => k256(TH_PM_UPDATE + padA(m) + pad(1))).join("");
  const sig = w.sign(k256("1901" + (await ds(SPOKE)) + k256(TH_SET_PM + padA(w.address) + k256(upd) + pad(nonce) + pad(DL))));
  const tuple = padA(w.address) + pad(0x80) + pad(nonce) + pad(DL) + pad(managers.length) + managers.map((m) => padA(m) + pad(1)).join("");
  return SPOKE.slice(2) + sel("setUserPositionManagersWithSig((address,(address,bool)[],uint256,uint256),bytes)") + pad(0x40) + pad(0x40 + tuple.length / 2) + tuple + bytesArg(sig.bytes);
}
async function takerAuth(w, kind, reserveId, spender, amount, used = 0n) {
  const nonce = (await keyedNonce(TAKER, w.address)) + used;
  const th = kind === "borrow" ? TH_BORROW : TH_WITHDRAW;
  const body = padA(SPOKE) + pad(reserveId) + padA(w.address) + padA(spender) + pad(amount) + pad(nonce) + pad(DL);
  const sig = w.sign(k256("1901" + (await ds(TAKER)) + k256(th + body)));
  const fn = kind === "borrow" ? "approveBorrowWithSig" : "approveWithdrawWithSig";
  return TAKER.slice(2) + sel(`${fn}((address,uint256,address,address,uint256,uint256,uint256),bytes)`) + body + pad(0x100) + bytesArg(sig.bytes);
}
async function collAuth(w, delegatee) {
  const nonce = await keyedNonce(CONFIG, w.address);
  const body = padA(SPOKE) + padA(w.address) + padA(delegatee) + pad(1) + pad(nonce) + pad(DL);
  const sig = w.sign(k256("1901" + (await ds(CONFIG)) + k256(TH_COLL + body)));
  return CONFIG.slice(2) + sel("setCanSetUsingAsCollateralPermissionWithSig((address,address,address,bool,uint256,uint256),bytes)") + body + pad(0xe0) + bytesArg(sig.bytes);
}
async function usdcPermit(w, spender, value) {
  const nonce = BigInt(await call(USDC, "0x" + sel("nonces(address)") + padA(w.address)));
  const sig = w.sign(k256("1901" + (await ds(USDC)) + k256(TH_PERMIT + padA(w.address) + padA(spender) + pad(value) + pad(nonce) + pad(DL))));
  return USDC.slice(2) + sel("permit(address,address,uint256,uint256,uint8,bytes32,bytes32)") + padA(w.address) + padA(spender) + pad(value) + pad(DL) + pad(sig.v) + sig.r + sig.s;
}
function encBytesArray(items) {
  let offs = "", body = "", off = items.length * 32;
  for (const it of items) { offs += pad(off); const b = bytesArg(it); body += b; off += b.length / 2; }
  return pad(items.length) + offs + body;
}
const loopData = (stock, margin, lev, slip, auths) =>
  "0x" + sel("loop(address,uint256,uint256,uint256,bytes[])") + padA(stock) + pad(margin) + pad(lev) + pad(slip) + pad(0xa0) + encBytesArray(auths);
const closeData = (stock, slip, auths) => "0x" + sel("close(address,uint256,bytes[])") + padA(stock) + pad(slip) + pad(0x60) + encBytesArray(auths);
const view = (fn, args) => "0x" + sel(fn) + args.join("");

async function simulate(calls, overrides) {
  const res = await rpc("eth_simulateV1", [{ blockStateCalls: [{ stateOverrides: overrides, calls }], validation: false }, "latest"]);
  return res[0].calls;
}

const creation = "0x" + readFileSync("build/contracts_StockLoop_sol_StockLoop.bin", "utf8").trim() + padA(FEE_WALLET);
const salt = pad(1);
const LOOP = "0x" + k256("ff" + CREATE2.slice(2) + salt + k256(creation)).slice(24);
const deploy = { from: "0x000000000000000000000000000000000000dead", to: CREATE2, data: "0x" + salt + creation.slice(2) };
function fund(...pairs) {
  const o = { [USDC]: { stateDiff: {} } };
  for (const [addr, usd] of pairs) {
    o[USDC].stateDiff["0x" + k256(padA(addr) + pad(9))] = "0x" + pad(BigInt(usd) * 1_000_000n);
    o[addr] = { balance: "0x" + (10n ** 18n).toString(16) };
  }
  return o;
}
const u = (r) => BigInt(r.returnData.slice(0, 66));
const show = (label, r) => console.log(`${r.status === "0x1" ? "PASS" : "FAIL"}  ${label}${r.status === "0x1" ? "" : "  " + (r.error?.message ?? "") + " " + (r.returnData ?? "").slice(0, 74)}`);

(async () => {
  console.log("StockLoop at", LOOP);
  const w = wallet();
  const stranger = wallet();
  const margin = 10_000_000n;
  const debt = margin / 2n;

  // A. signatures only, one tx each
  const auths = [
    await pmAuth(w, [GIVER, TAKER, CONFIG]),
    await collAuth(w, LOOP),
    await takerAuth(w, "borrow", USDC_RESERVE, LOOP, debt),
    await usdcPermit(w, LOOP, margin),
  ];
  const calls = [
    deploy,
    { from: w.address, to: LOOP, data: loopData(NVDA, margin, 15_000n, 200n, auths) },
    { from: w.address, to: SPOKE, data: view("getUserAccountData(address)", [padA(w.address)]) },
    { from: w.address, to: SPOKE, data: view("getUserTotalDebt(uint256,address)", [pad(USDC_RESERVE), padA(w.address)]) },
    { from: w.address, to: SPOKE, data: view("getUserSuppliedAssets(uint256,address)", [pad(NVDA_RESERVE), padA(w.address)]) },
    { from: w.address, to: USDC, data: view("balanceOf(address)", [padA(FEE_WALLET)]) },
    { from: w.address, to: USDC, data: view("balanceOf(address)", [padA(LOOP)]) },
  ];
  const a = await simulate(calls, fund([w.address, 20], [stranger.address, 20]));
  show("deploy", a[0]);
  show("A1 loop 1.5x with 4 signatures in one tx", a[1]);
  const acct = a[2].returnData.slice(2).match(/.{64}/g).map((x) => BigInt("0x" + x));
  console.log(`      health ${(Number(acct[2]) / 1e18).toFixed(3)}, debt ${Number(u(a[3])) / 1e6} USDC, NVDAc supplied ${Number(u(a[4])) / 1e8}, fee ${Number(u(a[5])) / 1e6} USDC, left in contract ${u(a[6])}`);

  // A2. close with one withdraw signature, in the same simulated chain (block 2)
  const supplied = u(a[4]);
  const wAuth = await takerAuth(w, "withdraw", NVDA_RESERVE, LOOP, supplied, 1n); // borrow permit used nonce 0
  const res2 = await rpc("eth_simulateV1", [{ blockStateCalls: [
    { stateOverrides: fund([w.address, 20]), calls: calls.slice(0, 2) },
    { calls: [
      { from: w.address, to: LOOP, data: closeData(NVDA, 200n, [wAuth]) },
      { from: w.address, to: SPOKE, data: view("getUserTotalDebt(uint256,address)", [pad(USDC_RESERVE), padA(w.address)]) },
      { from: w.address, to: SPOKE, data: view("getUserSuppliedAssets(uint256,address)", [pad(NVDA_RESERVE), padA(w.address)]) },
      { from: w.address, to: NVDA, data: view("balanceOf(address)", [padA(w.address)]) },
      { from: w.address, to: USDC, data: view("balanceOf(address)", [padA(w.address)]) },
    ] },
  ], validation: false }, "latest"]);
  const b = res2[1].calls;
  show("A2 close with 1 signature in one tx", b[0]);
  console.log(`      debt after ${u(b[1])}, NVDAc still supplied ${u(b[2])}, NVDAc in wallet ${Number(u(b[3])) / 1e8}, USDC in wallet ${Number(u(b[4])) / 1e6}`);

  // B. front-run: someone submits the user's signatures first; loop still works.
  const w2 = wallet();
  const auths2 = [await pmAuth(w2, [GIVER, TAKER, CONFIG]), await collAuth(w2, LOOP), await takerAuth(w2, "borrow", USDC_RESERVE, LOOP, debt), await usdcPermit(w2, LOOP, margin)];
  const fr = await simulate([
    deploy,
    ...auths2.map((x) => ({ from: stranger.address, to: "0x" + x.slice(0, 40), data: "0x" + x.slice(40) })),
    { from: w2.address, to: LOOP, data: loopData(NVDA, margin, 15_000n, 200n, auths2) },
  ], fund([w2.address, 20], [stranger.address, 1]));
  show("B  loop after a front-runner used all 4 signatures", fr[5]);

  // C. stranger tries to ride the user's allowances: their own loop reverts (no permission for them).
  const st = await simulate([
    deploy,
    { from: w.address, to: LOOP, data: loopData(NVDA, margin, 15_000n, 200n, auths) },
    { from: stranger.address, to: USDC, data: "0x" + sel("approve(address,uint256)") + padA(LOOP) + pad(margin) },
    { from: stranger.address, to: LOOP, data: loopData(NVDA, margin, 15_000n, 200n, []) },
    { from: stranger.address, to: SPOKE, data: view("getUserTotalDebt(uint256,address)", [pad(USDC_RESERVE), padA(w.address)]) },
  ], fund([w.address, 20], [stranger.address, 20]));
  console.log(`${st[3].status === "0x0" ? "PASS" : "FAIL"}  C  stranger's loop reverts without their own permissions (user's debt stays ${Number(u(st[4])) / 1e6})`);

  // D. 2x while US markets are closed is refused.
  const w3 = wallet();
  const auths3 = [await pmAuth(w3, [GIVER, TAKER, CONFIG]), await collAuth(w3, LOOP), await takerAuth(w3, "borrow", USDC_RESERVE, LOOP, margin), await usdcPermit(w3, LOOP, margin)];
  const d = await simulate([deploy, { from: w3.address, to: LOOP, data: loopData(NVDA, margin, 20_000n, 200n, auths3) }, { from: w3.address, to: LOOP, data: view("minHealthNow()", []) }], fund([w3.address, 20]));
  console.log(`      health floor now ${Number(u(d[2])) / 1e18}`);
  console.log(`${d[1].status === "0x0" ? "PASS (refused)" : "INFO (allowed)"}  D  2x loop: ${d[1].status === "0x0" ? (d[1].error?.message ?? "") : "went through"}`);
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
