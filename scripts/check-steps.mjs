// Checks that the step list reads every step text the wallet code writes. No network. Run: npm run check-steps
import { MINING, advance, confirmText, signText, worthShowing } from "../lib/signSteps.ts";
let bad = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const run = (...texts) => texts.reduce(advance, undefined);
const one = { at: 1, of: 1 };
check("second of three signatures", run(signText(1, 3), signText(2, 3)), { sign: { at: 2, of: 3, done: false } });
check("signed, now checking", run(signText(1, 1), "Checking…"), { sign: { ...one, done: true } });
check("signed, then confirm", run(signText(1, 1), "Checking…", confirmText(1, 1)), { sign: { ...one, done: true }, confirm: { ...one, mining: false } });
check("first of two is on its way", run(confirmText(1, 2), MINING), { confirm: { at: 1, of: 2, mining: true } });
check("second of two", run(confirmText(1, 2), MINING, confirmText(2, 2)), { confirm: { at: 2, of: 2, mining: false } });
check("basket sale signature", run("Sign in wallet · 1 signature for all · No gas"), { sign: { ...one, done: false } });
check("Loop signature", run("Sign 2 of 4 in your wallet: borrow USDC. No gas"), { sign: { at: 2, of: 4, done: false } });
check("o1 signature", run("Sign swap permission 3/7"), { sign: { at: 3, of: 7, done: false } });
check("ends clean", run(confirmText(1, 2), undefined), undefined);
check("one bundle shows no list", worthShowing(run("Confirm in your wallet", "Waiting for Base confirmation")), false);
check("one transaction shows no list", worthShowing(run(confirmText(1, 1), MINING)), false);
check("a signature shows the list", worthShowing(run(signText(1, 1))), true);
process.exit(bad ? 1 : 0);
