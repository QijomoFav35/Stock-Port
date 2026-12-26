/** Newsrooms with editors, and the wires companies publish on. Searched first, and trusted alone by lib/factCheck.ts. Any other site needs a second one saying the same. */
export const KNOWN_SITES =
  "reuters.com apnews.com bloomberg.com cnbc.com wsj.com ft.com nytimes.com washingtonpost.com bbc.com bbc.co.uk marketwatch.com barrons.com economist.com axios.com theguardian.com npr.org businesswire.com prnewswire.com globenewswire.com techcrunch.com theverge.com coindesk.com theblock.co".split(
    " ",
  );
/** A US government site, or a newsroom from the list. Subdomains count. */
export const trusted = (h: string) => /\.gov$/.test(h) || KNOWN_SITES.some((k) => h === k || h.endsWith(`.${k}`));
