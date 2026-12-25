// Checks what receipts and half-finished plans say. No network. Run: npm run check-money
import { encodeAbiParameters, encodeEventTopics, erc20Abi } from "viem";
import { received } from "../lib/received.ts";
import { stoppedAfter } from "../lib/partial.ts";
let bad = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got ${got}, want ${want}`}`);
};
const [USDC, STOCK, ME, POOL] = [1, 2, 3, 4].map((n) => `0x${String(n).repeat(40)}`);
const move = (token, from, to, value) => ({
  address: token,
  topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from, to } }),
  data: encodeAbiParameters([{ type: "uint256" }], [value]),
});
check("adds every payment", received([move(USDC, POOL, ME, 70n), move(USDC, POOL, ME, 5n)], USDC, ME), 75n);
check("takes off what left", received([move(USDC, POOL, ME, 70n), move(USDC, ME, POOL, 2n)], USDC, ME), 68n);
check("ignores other tokens", received([move(STOCK, POOL, ME, 9n)], USDC, ME), 0n);
check("ignores other wallets", received([move(USDC, POOL, STOCK, 9n)], USDC, ME), 0n);
check("ignores other events", received([{ address: USDC, topics: [`0x${"ab".repeat(32)}`], data: "0x" }], USDC, ME), 0n);

const plan = [{ label: "Approve NVDAc" }, { label: "Sell NVDAc" }];
check("nothing done", stoppedAfter(plan, 0, new Error()), undefined);
check("still pending", stoppedAfter(plan, 1, { why: "pending" }), undefined);
check("stopped halfway", stoppedAfter(plan, 1, new Error()), "Stopped after 1 of 2 steps. Done: Approve NVDAc. Not done: Sell NVDAc. Check your balance before you try again.");
process.exit(bad ? 1 : 0);
