// Pages that only read must not download wallet code. Adds up the scripts in each page's HTML, gzipped.
//   1. npm run build && npm start      2. npm run check-light -- [http://localhost:3000]
import { gzipSync } from "node:zlib";
const SITE = process.argv[2] ?? "http://localhost:3000";
const LIGHT = ["/", "/markets", "/insights", "/learn", "/learn/what-is-a-stock", "/docs", "/stats", "/stocks/nvdac", "/agents", "/risks", "/privacy", "/terms", "/next"];
const WALLET = ["/baskets", "/borrow", "/dashboard"]; // for comparison
const MAX_KB = 200;
const MARK = /useConnectorClient|WagmiProviderNotFound/; // wagmi
const seen = new Map();
async function script(src) {
  if (!seen.has(src)) {
    const text = await (await fetch(new URL(src, SITE))).text();
    seen.set(src, { kb: gzipSync(text).length / 1000, wallet: MARK.test(text) });
  }
  return seen.get(src);
}
let bad = 0;
for (const path of [...LIGHT, ...WALLET]) {
  const html = await (await fetch(SITE + path)).text();
  const srcs = [...new Set([...html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"(?![^>]*noModule)/gi)].map((m) => m[1]))];
  const all = await Promise.all(srcs.map(script));
  const kb = all.reduce((s, x) => s + x.kb, 0);
  const wallet = all.some((x) => x.wallet);
  const light = LIGHT.includes(path);
  const ok = light ? !wallet && kb <= MAX_KB : wallet; // the control pages prove the marker still works
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${path.padEnd(26)} ${kb.toFixed(0).padStart(4)} kB${wallet ? "  wallet code" : ""}`);
}
process.exit(bad ? 1 : 0);
