import type { TxAmount } from "@/lib/usage";

/** Home feed: hide test-sized dust (under $1) so the ticker shows real use. Rows without a USD amount stay. */
// A $1 buy can land at $0.995 after fees, and a Loan Guard top-up can be any size, so: hide only real dust
// (under $0.50) and never hide a Loan Guard action.
export const notDust = (t: { amount?: TxAmount; kind?: string }) =>
  t.kind === "guard" || !(t.amount && "usd" in t.amount && t.amount.usd < 0.5);
