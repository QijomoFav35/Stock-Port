import type { TxAmount } from "@/lib/usage";

/** Home feed: hide test-sized dust (under $1) so the ticker shows real use. Rows without a USD amount stay. */
export const notDust = (t: { amount?: TxAmount }) => !(t.amount && "usd" in t.amount && t.amount.usd < 1);
