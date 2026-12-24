/**
 * Stock logos stored in this site (public/stock-icons), so they show at once with no outside fetch.
 * Stocks without a file here fall back to the ticker badge.
 */
const FILES: Record<string, string> = {
  AAPL: "AAPL.png",
  AMD: "AMD.png",
  AMZN: "AMZN.png",
  ANT: "ANT.svg",
  CRCL: "CRCL.svg",
  GOOGL: "GOOGL.png",
  INTC: "INTC.png",
  META: "META.png",
  MSFT: "MSFT.png",
  MSTR: "MSTR.png",
  NFLX: "NFLX.png",
  NOW: "NOW.png",
  NVDA: "NVDA.png",
  ORCL: "ORCL.png",
  PLTR: "PLTR.png",
  SNDK: "SNDK.svg",
  SPCX: "SPCX.svg",
  TSLA: "TSLA.png",
};

/** "/stock-icons/TSLA.png" for TSLAc (or TSLA). Pass absolute for images rendered off-site (share cards). */
export function stockIcon(symbol: string, absolute = false): string | undefined {
  const f = FILES[symbol.replace(/c$/, "").toUpperCase()];
  if (!f) return undefined;
  const path = `/stock-icons/${f}`;
  if (!absolute) return path;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro").replace(/\/$/, "");
  return site + path;
}
