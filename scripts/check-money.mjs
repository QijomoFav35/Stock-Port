// Checks what receipts and half-finished plans say, how typed amounts are read, and that a sale takes the typed dollars. No network. Run: npm run check-money
import { encodeAbiParameters, encodeEventTopics, erc20Abi } from "viem";
import { received } from "../lib/received.ts";
import { stoppedAfter } from "../lib/partial.ts";
import { readAmount, usesDecimalComma } from "../lib/amount.ts";
import { floor2 } from "../lib/format.ts";
import { shareFor, shareOf } from "../lib/sellShare.ts";
import { impactText, priceImpact } from "../lib/priceImpact.ts";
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

for (const [typed, want] of [
  ["1,000", "1000"], ["1.234,50", "1234.50"], ["1,234.50", "1234.50"], ["1,234,567", "1234567"], ["1.234.567", "1234567"], ["1.234.567,5", "1234567.5"],
  ["1,5", "1.5"], ["0,125", "0.125"], ["$ 25", "25"], ["", ""], [".5", ".5"],
  ["1,2,3", undefined], ["1,23.45", undefined], ["12.34,5", undefined], ["1,234.5.6", undefined], ["0,123,456", undefined], ["1.2.3", undefined], ["1e5", undefined], ["-5", undefined],
  ["1 000", "1000"], ["1\u202f234\u202f567,5", "1234567.5"], ["1 000.50", "1000.50"], ["25 $", "25"], ["$1,000", "1000"],
  ["10$20", undefined], ["2_5", undefined], ["$$5", undefined], ["1  000", undefined], ["1 2.5", undefined], ["12345 678", undefined], ["1 2", ""], ["1 23", ""],
  ["1,234,", ""], ["1,234,5", ""], ["1,234,56", ""],
]) check(`reads "${typed}"`, readAmount(typed), want);
// Where a comma marks the decimals, one more zero never changes the amount.
for (const [typed, want] of [["1,00", "1.00"], ["1,000", "1.000"], ["12,345", "12.345"], ["1.234,50", "1234.50"], ["1,234,567", "1234567"], ["1.5", "1.5"], ["1.000", "1.000"], ["1 000,50", "1000.50"]])
  check(`reads "${typed}" with a decimal comma`, readAmount(typed, true), want);
for (const [language, want] of [["en-US", false], ["en-NG", false], ["en-GB", false], ["de-DE", true], ["fr-FR", true], ["pt-BR", true], ["es", true], ["tr", true], ["zh-CN", false], ["en", false], ["??", false]])
  check(`${language} decimal comma`, usesDecimalComma(language), want);
// The safe maximum never leaves health under the floor, and health under the floor never reads as the floor.
let over = 0;
for (let c = 1; c < 5000; c++) {
  const weighted = c * 0.7913;
  const most = floor2(weighted / 1.3 - 1e-6);
  if (most > 0 && weighted / most < 1.3) over++;
}
check("safe maximum keeps the floor", over, 0);
check("1.2996 reads as 1.29", floor2(1.2996).toFixed(2), "1.29");
// Every key on the way to a number must be let through, or it can't be typed.
for (const whole of ["1,234,567.89", "12.345.678,9", "1234.56", "0,125"])
  check(`"${whole}" can be typed`, [...whole].every((_, i) => readAmount(whole.slice(0, i + 1)) !== undefined), true);

const E8 = 10n ** 8n;
for (const held of [1_000, 10_000, 50_000, 100_000, 2_000_000])
  for (const want of [1, 7.77, 999.5]) {
    const sold = Number(shareOf(BigInt(held) * E8, shareFor(want, held))) / 1e8; // one token = $1
    check(`$${want} out of $${held} sells $${want}`, Math.abs(sold - want) < 0.005, true);
  }
check("all of it leaves nothing behind", shareOf(123_456_789n, shareFor(100, 100.004)), 123_456_789n);
check("a quarter by button", shareOf(1_000n, 2_500), 250n);
check("more than held is refused", shareFor(101, 100), undefined);
check("nothing is refused", shareFor(0, 100), undefined);
check("price impact", impactText(priceImpact(100, 93.8)), "6.2%");
check("price impact: a gain is none", impactText(priceImpact(100, 100.4)), "<0.1%");
check("price impact: everything lost", priceImpact(100, 0), 100);
check("price impact: no reference price", impactText(priceImpact(undefined, 90)), "Unavailable");
process.exit(bad ? 1 : 0);
