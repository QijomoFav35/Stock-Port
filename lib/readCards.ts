/** Market read cards: shared types and the color for each signal. Client-safe, no server imports. */

export type ReadKind = "premarket" | "intraday" | "onchain" | "market" | "why" | "flow" | "hint" | "gap" | "risk" | "corp" | "weekend";
export type ReadTone = "green" | "red" | "white" | "blue" | "yellow" | "cerulean" | "lime";

export type ReadCard = {
  /** When this card was made. Set by lib/marketRead.ts. */
  at?: number;
  /** Passed the fact check (lib/factCheck.ts). A card written by a model isn't shown without it. */
  checked?: number;
  /** Used in the share link: /read/<id>. */
  id: string;
  kind: ReadKind;
  tone: ReadTone;
  tag: string;
  headline: string;
  line: string;
  source: string;
  /** Where an explanation comes from, linked when there is a page to open. */
  sources?: { label: string; url?: string }[];
  /** Ready-to-post text for X, without the link (the link is added when sharing). */
  share: string;
  cta?: { href: string; label: string };
  /** A second, quieter link. */
  more?: { href: string; label: string };
};

/** Warm, matte colors (Ace, Dec 28). No white and no bright brand colors here. Green still means up, clay means down. */
export const TONES: Record<ReadTone, { bg: string; fg: string; chip: string; border?: string; button: string; buttonText: string }> = {
  green: { bg: "#C6CEAE", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
  red: { bg: "#DFA78D", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
  white: { bg: "#EFE4D2", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
  blue: { bg: "#4A3730", fg: "#FFF8EE", chip: "rgba(255,248,238,0.16)", button: "#FFF8EE", buttonText: "#2B2118" },
  yellow: { bg: "#E3BE72", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
  cerulean: { bg: "#DCC0B2", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
  lime: { bg: "#DAD6A6", fg: "#2B2118", chip: "rgba(43,33,24,0.10)", button: "#2B2118", buttonText: "#FFF8EE" },
};

/** What a card id in a share link looks like. */
export const isReadId = (k: unknown): k is string => typeof k === "string" && /^[a-z]{2,10}(-[a-z]{1,8})?$/.test(k);

/** Which cards belong on which page: insights explain the market, loan warnings live with Loan Guard. */
export const INSIGHT_KINDS: ReadKind[] = ["premarket", "intraday", "onchain", "gap", "market", "why", "flow", "hint"];
export const MORE_KINDS: ReadKind[] = [...INSIGHT_KINDS, "corp"];
export const LOAN_KINDS: ReadKind[] = ["risk", "weekend"];
