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

/** Warm, matte colors, picked by Ace: coral, golden and navy. No white and no brown. Green still means up, coral means down. */
export const TONES: Record<ReadTone, { bg: string; fg: string; chip: string; border?: string; button: string; buttonText: string }> = {
  green: { bg: "#A3CFA0", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
  red: { bg: "#F0997D", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
  white: { bg: "#F6C667", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
  blue: { bg: "#1D2B6B", fg: "#FFFFFF", chip: "rgba(255,255,255,0.18)", button: "#FFFFFF", buttonText: "#14161C" },
  yellow: { bg: "#F2B04E", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
  cerulean: { bg: "#AFC4F2", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
  lime: { bg: "#D5DD8E", fg: "#14161C", chip: "rgba(20,22,28,0.09)", button: "#14161C", buttonText: "#FFFFFF" },
};

/** What a card id in a share link looks like. */
export const isReadId = (k: unknown): k is string => typeof k === "string" && /^[a-z]{2,10}(-[a-z]{1,8})?$/.test(k);

/** Which cards belong on which page: insights explain the market, loan warnings live with Loan Guard. */
export const INSIGHT_KINDS: ReadKind[] = ["premarket", "intraday", "onchain", "gap", "market", "why", "flow", "hint"];
export const MORE_KINDS: ReadKind[] = [...INSIGHT_KINDS, "corp"];
export const LOAN_KINDS: ReadKind[] = ["risk", "weekend"];
