import type { Address, WalletClient } from "viem";
import { base } from "viem/chains";

/** Wallets whose owner refused the smart account upgrade. They confirm step by step from then on. */
const oneByOne = new Set<string>();

/** Did the owner refuse the upgrade that a bundle needs? (EIP-5792 code 5750) */
function refusedUpgrade(e: unknown): boolean {
  for (let x = e as { code?: number; cause?: unknown } | undefined, i = 0; x && i < 8; x = x.cause as typeof x, i++) if (x.code === 5750) return true;
  return false;
}

/** Send one bundle. After a refused upgrade the next try goes step by step, instead of failing the same way for good. */
export async function sendBundle(wc: WalletClient, args: Parameters<WalletClient["sendCalls"]>[0]) {
  try {
    return await wc.sendCalls(args);
  } catch (e) {
    if (!refusedUpgrade(e)) throw e;
    const who = args.account ?? wc.account;
    if (who) oneByOne.add((typeof who === "string" ? who : who.address).toLowerCase());
    throw new Error("Your wallet stays as it is. Press the button again to confirm step by step.");
  }
}

/** EIP-5792 capabilities we care about on Base. Wallets without EIP-5792 report none. */
export async function getBaseCapabilities(wc: WalletClient, account: Address) {
  try {
    const caps = (await wc.getCapabilities({ account, chainId: base.id })) as Record<
      string,
      { status?: string; supported?: boolean } | undefined
    >;
    const atomic = !oneByOne.has(account.toLowerCase()) && ["supported", "ready"].includes(caps?.atomic?.status ?? "");
    const dataSuffix = caps?.dataSuffix?.supported === true;
    const paymaster = caps?.paymasterService?.supported === true;
    return { atomic, dataSuffix, paymaster };
  } catch {
    return { atomic: false, dataSuffix: false, paymaster: false }; // wallet has no EIP-5792 support
  }
}

/**
 * Plain words for our contracts' revert reasons: what went wrong and what to do next.
 * Matched by error name (when the ABI knows it) or by its 4-byte selector (when it doesn't).
 */
const PLAIN: [name: string, selectors: string[], text: string][] = [
  ["HealthTooLow", ["0x12feef53"], "That would push your loan health too low. Borrow less, or add more stock first."],
  ["Healthy", ["0xe0b4aa5a"], "Your loan is healthy, so Loan Guard has nothing to repay right now."],
  ["MarketClosed", ["0x0b5f6bf0"], "US markets are closed, so stock prices are frozen. Try again when they open (Monday to Friday, 9:30 AM ET)."],
  ["StaleFeed", ["0xa0cd3bb2", "0xbad597d5"], "The stock's reference price is out of date right now. Try again in a few minutes."],
  ["TooSmall", ["0xd313d3a2"], "The amount is too small. Try a bigger amount (at least $5 for a community treasury)."],
  ["Insufficient", ["0x1dc930eb"], "Not enough balance, or the price moved too much during the trade. Check your balance and try again."],
  ["OverLimit", ["0xb92612ed"], "That's over the limit you set. Lower the amount or raise your limit."],
  ["TooSoon", ["0xe86f59ea"], "Too soon since the last trade. AutoPilot trades at most once a day."],
  ["NotSafe", ["0x9dc4246e"], "Only the community Safe can do this. Send it from the Safe app."],
  ["NotASafe", ["0x5c68a365"], "That address isn't a Safe on Base. Create one at app.safe.global and paste its address."],
  ["NotCreator", ["0x93687c0b"], "Only the person who started this community can open its treasury."],
  ["AlreadyOpen", ["0x965f8d94"], "This community already has a treasury."],
  ["AlreadyInCrew", ["0xaf095407"], "You're already in a community. Leave it first to join another."],
  ["NotInCrew", ["0xb4ac9ef1"], "You're not in a community."],
  ["CrewExists", ["0x9c12a8fa"], "That community name is taken. Pick another."],
  ["NoSuchCrew", ["0x64e99a4f"], "That community doesn't exist."],
  ["BadSlug", ["0x18f46120"], "Community names use 3 to 24 letters, numbers or dashes."],
  ["NotPayee", ["0x56cab67b"], "That payee isn't on your approved list. Add it first."],
  ["NotAgent", ["0x0d9ab13f"], "This wallet isn't the agent you picked."],
  ["Off", ["0x369554cf"], "This is switched off. Turn it on in your settings first."],
  ["NotArmed", ["0x8db2750a"], "Loan Guard isn't set up for this loan yet."],
  ["ManagerNotApproved", ["0x3f9cce9f"], "Approve Loan Guard on Aave first, then try again."],
  ["NoReserve", ["0x753a7747"], "Your Loan Guard USDC reserve is empty. Add some USDC to it."],
  ["NotAllowed", ["0x3d693ada"], "That token or action isn't allowed here."],
  ["BadBasket", ["0x10e79951"], "That basket can't be used here. Pick another basket."],
  ["BadRules", ["0x0e3264aa"], "Those settings aren't valid. Check the numbers and try again."],
  ["BadConfig", ["0x07cc321c"], "Those settings aren't valid. Check the numbers and try again."],
  ["BadLegs", ["0xcd70b4b4"], "That trade isn't valid for this basket."],
  ["TooManyLegs", ["0x85d53c40"], "Too many stocks in one trade."],
  ["TooManyPayees", ["0x70f6fab0"], "You've hit the payee limit. Remove one first."],
  ["TooManyCrews", ["0x1226620b"], "The community list is full."],
  ["TransferFailed", ["0x90b8ec18"], "A token transfer failed. Check your balance and approvals, then try again."],
];

export function shortError(e: unknown) {
  if ((e as Error)?.name === "TxNotDone") return (e as Error).message; // already sent, lib/waitMined.ts
  const m = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  const full = `${m} ${(e as Error)?.message ?? ""}`;
  for (const [name, selectors, text] of PLAIN) {
    if (new RegExp(`\\b${name}\\(`).test(full) || selectors.some((sel) => full.includes(sel))) return text;
  }
  if (/too little received|price slippage|\bSTF\b/i.test(full)) return "The price moved too much while your trade was waiting. Try again, or try a smaller amount.";
  if (/insufficient funds/i.test(full)) return "Not enough ETH on Base to pay the network fee. Add a little ETH and try again.";
  if (/exceeds (the )?balance|transfer amount exceeds/i.test(full)) return "Not enough balance for this amount. Lower it and try again.";
  if (/user rejected|denied/i.test(full)) return "You cancelled in your wallet.";
  if (/timeout|timed out|network|fetch failed/i.test(full)) return "Base didn't answer in time. Check your connection and try again.";
  if (/does not match the target chain|\bchain\b.*(mismatch|unsupported|switch)|(mismatch|unsupported|switch).*\bchain/i.test(m)) return "Switch your wallet to Base and try again.";
  return m.length > 240 ? m.slice(0, 240) + "…" : m;
}

/** True when the user pressed "reject" in their wallet (EIP-1193 code 4001). */
export function isUserRejection(e: unknown) {
  const err = e as { code?: number; cause?: { code?: number }; name?: string };
  return err?.code === 4001 || err?.cause?.code === 4001 || err?.name === "UserRejectedRequestError";
}
