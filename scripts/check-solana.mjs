// Checks the Solana bridge's safety check with real LI.FI transactions of Dec 30, 2026, and with the same ones tampered
// with. No network. Run: npm run check-solana
import { readFileSync } from "node:fs";
import { SOL_NATIVE, SOL_USDC, checkDryRun, checkSolanaTx, fromBase58, isSolAddress, isSolSignature, readTable, readTx, toBase58, tokenAccount } from "../lib/solanaTx.ts";

const data = JSON.parse(readFileSync(new URL("./data/solana-bridge.json", import.meta.url), "utf8"));
let bad = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got "${got}", want "${want}"`}`);
};
const why = (f) => {
  try {
    f();
    return "accepted";
  } catch (e) {
    return e.message;
  }
};
const bytes = (n) => Uint8Array.from(Buffer.from(data[n].tx, "base64"));
const load = (n) => {
  const { want, tables, at } = data[n];
  return { tx: readTx(bytes(n)), tables: new Map(Object.entries(tables)), want: { ...want, amount: BigInt(want.amount), minimum: BigInt(want.minimum) }, at };
};
const run = (n, change = () => {}, later = 0) => {
  const x = load(n);
  change(x);
  return why(() => checkSolanaTx(x.tx, x.tables, x.want, x.at + later));
};
const EVIL = "HLixVmXdBqzP1sXT9au4BHcvUjDgx5ev16cEJdd9tUSM";
const at = (x, i) => x.tx.instructions.at(i);
const add = (x, key) => x.tx.keys.push(key) - 1;
/** Lookups come after the fixed keys, so a new fixed key moves them up by one. */
const insert = (x, key) => {
  const n = x.tx.keys.length;
  for (const i of x.tx.instructions) {
    i.accounts = i.accounts.map((a) => (a >= n ? a + 1 : a));
    if (i.program >= n) i.program++;
  }
  return add(x, key);
};
/** Puts a stranger in place of one account. */
const swap = (x, i, account) => {
  const evil = insert(x, EVIL);
  at(x, i).accounts[account] = evil;
};
const put = (d, i, n, size) => {
  for (let k = 0; k < size; k++) d[i + k] = Number((BigInt(n) >> BigInt(8 * k)) & 255n);
};

for (const n of ["sol", "soleth", "usdceth"]) check(`${n}: too little in the order`, run(n, (x) => put(at(x, -1).data, 8, 1000, 8)), "the bridge order has too little in it");
for (const n of ["usdc", "sol", "soleth", "usdceth"]) {
  check(`${n}: the real one`, run(n), "accepted");
  check(`${n}: another receiver`, run(n, (x) => (at(x, -1).data[56] ^= 1)), "the money would go to another address");
  check(`${n}: my account changed`, run(n, (x) => (x.want.account = "0x000000000000000000000000000000000000dEaD")), "the money would go to another address");
  check(`${n}: another network`, run(n, (x) => put(at(x, -1).data, 57, 2, 2)), "the bridge ends on another network");
  check(`${n}: another token`, run(n, (x) => (at(x, -1).data[90] ^= 1)), "the bridge ends in another token");
  check(`${n}: less arrives`, run(n, (x) => put(at(x, -1).data, 91, 1, 8)), "less would arrive than shown");
  check(`${n}: a higher minimum on screen`, run(n, (x) => (x.want.minimum *= 2n)), "less would arrive than shown");
  check(`${n}: no minimum on screen`, run(n, (x) => (x.want.minimum = 0n)), "less would arrive than shown");
  check(`${n}: another amount`, run(n, (x) => (x.want.amount -= 1n)), "the bridge asked for a different amount");
  check(`${n}: another payer`, run(n, (x) => (x.want.payer = EVIL)), "someone else would have to sign too");
  check(`${n}: a second signer`, run(n, (x) => (x.tx.signers = 2)), "someone else would have to sign too");
  check(`${n}: refund to a stranger`, run(n, (x) => swap(x, -1, 1)), "a refund would go to another address");
  check(`${n}: an extra call`, run(n, (x) => swap(x, -1, 6)), "the bridge runs extra steps on the way");
  check(`${n}: a refund that eats the money`, run(n, (x) => put(at(x, -1).data, 115, 10n ** 12n, 8)), "a refund would cost too much");
  check(`${n}: a big protocol fee`, run(n, (x) => (at(x, -1).data[164] = 200)), "the bridge fee is too high");
  check(`${n}: an order that ended`, run(n, () => {}, 86_400), "the bridge order has no sensible end time");
  check(`${n}: a huge network fee`, run(n, (x) => put(at(x, 1).data, 1, 10n ** 12n, 8)), "the network fee is too high");
  check(`${n}: an unknown program`, run(n, (x) => x.tx.instructions.unshift({ program: insert(x, EVIL), accounts: [0], data: Uint8Array.of(1) })), "an unknown program would run");
  check(`${n}: something after the bridge`, run(n, (x) => x.tx.instructions.push(structuredClone(at(x, 0)))), "something runs after the bridge");
  check(`${n}: no bridge at all`, run(n, (x) => x.tx.instructions.pop()), "there is no bridge in it");
  check(`${n}: an address list we don't have`, run(n, (x) => x.tables.clear()), "an address is unknown");
  // Every single byte of the order changed on its own: only parts that can't hurt may pass (random number, referrer, end time and fees within limits, auction kind).
  const free = [];
  for (let i = 0; i < 198; i++) if (run(n, (x) => (at(x, -1).data[i] ^= 0x80)) === "accepted") free.push(i);
  const harmless = (i) => (i >= 131 && i <= 162) || i >= 165 || (i >= 17 && i <= 24) || i === 16 || (i >= 91 && i <= 122) || (i >= 123 && i <= 125) || (n !== "usdc" && i >= 8 && i <= 15);
  check(`${n}: bytes of the order that may differ`, free.filter((i) => !harmless(i)).join(), "");
}
check("usdc: the token goes elsewhere", run("usdc", (x) => swap(x, -2, 2)), "the money doesn't match the bridge order");
check("usdc: the bridge gets less than was sent", run("usdc", (x) => put(at(x, -1).data, 8, 19_000_000, 8)), "the money doesn't match the bridge order");
check("usdc: a bigger fee", run("usdc", (x) => { put(at(x, 3).data, 1, 1_050_000, 8); put(at(x, -2).data, 1, 18_950_000, 8); }), "the bridge fee is too high");
check("usdc: an approval instead of a fee", run("usdc", (x) => (at(x, 3).data[0] = 13)), "a token would leave your wallet in an unknown way");
check("usdc: SOL leaves too", run("usdc", (x) => { const s = x.tx.keys.indexOf(SOL_NATIVE); const d = new Uint8Array(12); d[0] = 2; put(d, 4, 10 ** 9, 8); x.tx.instructions.unshift({ program: s < 0 ? insert(x, SOL_NATIVE) : s, accounts: [0, 1], data: d }); }), "SOL would leave your wallet in an unknown way");
check("sol: left over SOL goes elsewhere", run("sol", (x) => swap(x, -2, 2)), "an account would be closed");
check("sol: asked for USDC", run("sol", (x) => (x.want.token = SOL_USDC)).startsWith("accepted"), false);
for (const n of ["sol", "usdceth"]) {
  const j = (x) => x.tx.instructions.find((i) => ["bb64facc", "d1985393"].includes(Buffer.from(i.data.slice(0, 4)).toString("hex")));
  const kind = (x) => (Buffer.from(j(x).data.slice(0, 1)).toString("hex") === "bb" ? { amount: 8, from: 1, to: 7 } : { amount: 9, from: 2, to: 5 });
  const strange = (what) => (x) => {
    const evil = insert(x, EVIL);
    j(x).accounts[kind(x)[what]] = evil;
  };
  check(`${n}: the swap takes more`, /different amount/.test(run(n, (x) => (j(x).data[kind(x).amount + 4] ^= 1))), true);
  check(`${n}: the swap pays a stranger`, run(n, strange("to")), "the money doesn't match the bridge order");
  check(`${n}: the swap takes another account`, run(n, strange("from")), "a swap would use another token");
  check(`${n}: another kind of swap`, run(n, (x) => (j(x).data[0] ^= 1)), "a swap can't be read");
  check(`${n}: two swaps`, run(n, (x) => x.tx.instructions.splice(x.tx.instructions.indexOf(j(x)), 0, structuredClone(j(x)))), "a swap can't be read");
}
check("relay: the money can't be followed", run("relay"), "an unknown program would run");

check("cut off", why(() => readTx(bytes("usdc").slice(0, -5))), "the transaction is cut off");
check("extra data", why(() => readTx(Uint8Array.from([...bytes("usdc"), 0]))), "the transaction has extra data");
check("old kind", why(() => readTx(bytes("usdc").map((b, i) => (i === 65 ? 1 : b)))), "the transaction is of an unknown kind");
check("not an address list", why(() => readTable(new Uint8Array(60))), "an address list can't be read");

const me = data.usdc.want.payer;
const bal = (mint, amount, owner = me) => ({ mint, owner, uiTokenAmount: { amount } });
const dry = (o, want) => why(() => checkDryRun({ err: null, preBalances: [10 ** 9], postBalances: [10 ** 9 - 10 ** 6], preTokenBalances: [bal(SOL_USDC, "50"), bal("X", "7")], postTokenBalances: [bal(SOL_USDC, "30"), bal("X", "7")], ...o }, { payer: me, token: SOL_USDC, amount: 20n, ...want }));
check("test run: as asked", dry({}), "accepted");
check("test run: too much USDC", dry({ postTokenBalances: [bal(SOL_USDC, "29"), bal("X", "7")] }), "a token would leave your wallet");
check("test run: another token goes", dry({ postTokenBalances: [bal(SOL_USDC, "30")] }), "a token would leave your wallet");
check("test run: the account changes hands", dry({ postTokenBalances: [bal(SOL_USDC, "30"), bal("X", "7", EVIL)] }), "a token would leave your wallet");
check("test run: too much SOL", dry({ postBalances: [10 ** 9 - 10 ** 7 - 1] }), "too much SOL would leave your wallet");
check("test run: SOL as asked", dry({ postTokenBalances: [bal(SOL_USDC, "50"), bal("X", "7")], postBalances: [10 ** 9 - 5 * 10 ** 8] }, { token: SOL_NATIVE, amount: 5n * 10n ** 8n }), "accepted");
check("test run: no balances", dry({ preTokenBalances: undefined }), "the test run gave no balances");

check("USDC account of a wallet", tokenAccount(me, SOL_USDC), "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B");
check("base58 there and back", toBase58(fromBase58(SOL_NATIVE)), SOL_NATIVE);
for (const [a, want] of [[me, true], [SOL_NATIVE, true], ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", false], [me.slice(4), false], ["", false]]) check(`address "${a}"`, isSolAddress(a), want);
check("a signature is not an address", isSolSignature(me), false);
process.exit(bad ? 1 : 0);
