// Checks the bridge's safety check with real LI.FI transactions of Dec 30, 2026, and with the same ones tampered with.
// No network. Run: npm run check-bridge
import { readFileSync } from "node:fs";
import { ALLOWED, checkBridgeCall } from "../lib/bridgeTx.ts";

const data = JSON.parse(readFileSync(new URL("./data/bridge-calls.json", import.meta.url), "utf8"));
let bad = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got "${got}", want "${want}"`}`);
};
const EVIL = "0x000000000000000000000000000000000000dEaD";
const run = (n, change = () => {}) => {
  const x = structuredClone(data[n]);
  x.want.amount = BigInt(x.want.amount);
  x.want.minimum = BigInt(x.want.minimum);
  change(x);
  try {
    checkBridgeCall(x.tx, x.want);
    return "accepted";
  } catch (e) {
    return e.message;
  }
};
/** Puts another address wherever this one stands in the call. */
const replace = (x, a, b) => (x.tx.data = x.tx.data.replaceAll(a.slice(2).toLowerCase(), b.slice(2).toLowerCase()));
/** The nth place where it stands, counted from 0. */
const replaceOne = (x, a, b, n) => {
  const parts = x.tx.data.split(a.slice(2).toLowerCase());
  x.tx.data = parts.map((p, i) => (i === 0 ? p : (i === n + 1 ? b : a).slice(2).toLowerCase() + p)).join("");
};

const good = Object.keys(data).filter((n) => n !== "deposit");
for (const n of good) {
  const { want } = data[n];
  check(`${n}: the real one`, run(n), "accepted");
  check(`${n}: another receiver`, run(n, (x) => replaceOne(x, want.account, EVIL, 0)), "the money would go to another address");
  check(`${n}: my account changed`, run(n, (x) => (x.want.account = EVIL)), "the money would go to another address");
  check(`${n}: another contract`, run(n, (x) => (x.tx.to = EVIL)), "the bridge pointed at an unknown contract");
  check(`${n}: another network`, run(n, (x) => (x.want.toChainId = 42161)), "the bridge ends on another network");
  check(`${n}: more money`, run(n, (x) => (x.tx.value = `0x${(BigInt(x.tx.value) + 1n).toString(16)}`)), "the bridge asked for a different amount");
  check(`${n}: another amount asked`, run(n, (x) => (x.want.amount += 1n)), "the bridge asked for a different amount");
  check(`${n}: an unknown function`, run(n, (x) => (x.tx.data = `0xa3443faa${x.tx.data.slice(10)}`)), "this route can't be checked");
  check(`${n}: cut short`, run(n, (x) => (x.tx.data = x.tx.data.slice(0, 700))), "the bridge call can't be read");
}
// The refund address, on the routes that name one. The payer and the receiver are two addresses in these samples.
for (const n of good.filter((n) => n !== "gaszip")) check(`${n}: a refund to a stranger`, run(n, (x) => replace(x, x.want.payer, EVIL)), "a refund would go to another address");
// The inner receiver of a route, with LI.FI's own header left alone.
for (const n of ["across", "acrossOut", "acrossEth", "intents"]) check(`${n}: another receiver inside`, run(n, (x) => replaceOne(x, x.want.account, EVIL, 1)), "the money would go to another address");
// What arrives.
for (const n of ["across", "acrossOut", "intents", "near"]) check(`${n}: another token arrives`, run(n, (x) => (x.want.toToken = EVIL)), "the bridge ends in another token");
for (const n of ["across", "acrossOut", "acrossEth", "intents", "near"]) check(`${n}: a higher minimum on screen`, run(n, (x) => (x.want.minimum *= 2n)), "less would arrive than shown");
// LI.FI's smart deposits pay a new address that nobody can place.
check("a smart deposit", run("deposit"), "the money would go to another address");
// Relay, Symbiosis, Squid, Stargate, Glacis, and LI.FI's swap-only call.
for (const s of ["0xb94289bb", "0xa3443faa", "0xe23b7a08", "0xc46059b2", "0x3f313808", "0xa8f66666", "0x14d53077", "0xa6010a66", "0xbbbf77d5", "0x4666fc80"]) check(`${s} is not allowed`, ALLOWED.has(s), false);
check("functions allowed", ALLOWED.size, 18);
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
