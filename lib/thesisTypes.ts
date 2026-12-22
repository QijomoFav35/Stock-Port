/** What a stock page shows as its bull and bear case. Client-safe, no server imports. */
export type ThesisView = {
  symbol: string;
  ticker: string;
  name: string;
  /** When it was written. */
  at: number;
  bull: string[];
  bear: string[];
  watch?: string;
};
export type Quote = { price: number; d1?: number; when: string };
