/** The step texts of a trade that a wallet confirms one by one, and how far along they say it is. */
export const signText = (i: number, n: number) => (n > 1 ? `Sign in wallet · ${i} of ${n} · No gas` : "Sign in wallet · No gas");
export const confirmText = (i: number, n: number) => (n > 1 ? `Confirm in wallet · ${i} of ${n}` : "Confirm in wallet");
export const MINING = "Waiting for confirmation";

type Count = { at: number; of: number };
export type Progress = { sign?: Count & { done: boolean }; confirm?: Count & { mining: boolean } };

const count = (m: RegExpExecArray): Count => ({ at: Number(m[1] ?? 1), of: Number(m[2] ?? 1) });
const SIGN = [/^Sign in wallet · (\d+) of (\d+) · No gas$/, /^Sign in wallet · (?:1 signature for all · )?No gas$/, /^Sign (\d+) of (\d+) in your wallet: /, /^Sign swap permission (\d+)\/(\d+)$/];
const CONFIRM = [/^Confirm in wallet · (\d+) of (\d+)$/, /^Confirm in wallet$/];
const read = (list: RegExp[], text: string) => {
  for (const r of list) {
    const m = r.exec(text);
    if (m) return count(m);
  }
};

/** Where the trade is after this text. Wallets that do it all in one confirmation never get past undefined. */
export function advance(was: Progress | undefined, text: string | undefined): Progress | undefined {
  if (!text) return undefined;
  const s = read(SIGN, text);
  if (s) return { sign: { ...s, done: false } };
  const sign = was?.sign && { ...was.sign, done: true };
  const c = read(CONFIRM, text);
  if (c) return { sign, confirm: { ...c, mining: false } };
  if (!was) return undefined;
  return { sign, confirm: was.confirm && { ...was.confirm, mining: text === MINING } };
}

/** One plain confirmation needs no list: the button says it. */
export const worthShowing = (p?: Progress) => !!p && (!!p.sign || (p.confirm?.of ?? 1) > 1);
