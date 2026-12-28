/** Names of the stocks. Kept apart from lib/insights.ts, so code in the browser can use them. */
/** Everyday name, and what headlines call it. */
export const COMPANY: Record<string, { name: string; news: string }> = {
  NVDAc: { name: "Nvidia", news: "Nvidia" },
  AAPLc: { name: "Apple", news: "Apple" },
  MSFTc: { name: "Microsoft", news: "Microsoft" },
  GOOGLc: { name: "Google", news: "Alphabet" },
  AMZNc: { name: "Amazon", news: "Amazon" },
  METAc: { name: "Meta", news: "Meta" },
  TSLAc: { name: "Tesla", news: "Tesla" },
  SPCXc: { name: "SpaceX", news: "SpaceX" },
  ANTc: { name: "Anthropic", news: "Anthropic" },
  MSTRc: { name: "Strategy", news: "MicroStrategy" },
  CRCLc: { name: "Circle", news: "Circle" },
  SNDKc: { name: "Sandisk", news: "Sandisk" },
  NFLXc: { name: "Netflix", news: "Netflix" },
  ORCLc: { name: "Oracle", news: "Oracle" },
  PLTRc: { name: "Palantir", news: "Palantir" },
  AMDc: { name: "AMD", news: "AMD" },
  NOWc: { name: "ServiceNow", news: "ServiceNow" },
  INTCc: { name: "Intel", news: "Intel" },
};
export const ticker = (symbol: string) => symbol.replace(/c$/, "");
export const companyName = (symbol: string) => COMPANY[symbol]?.name ?? ticker(symbol);
