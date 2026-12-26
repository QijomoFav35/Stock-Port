/** Market read cards: shared types and the color for each signal (Base palette). Client-safe, no server imports. */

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

export const TONES: Record<ReadTone, { bg: string; fg: string; chip: string; border?: string; button: string; buttonText: string }> = {
  green: { bg: "#66C800", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
  red: { bg: "#FC401F", fg: "#FFFFFF", chip: "rgba(255,255,255,0.22)", button: "#FFFFFF", buttonText: "#FC401F" },
  white: { bg: "#FFFFFF", fg: "#0A0B0D", chip: "#EEF0F3", border: "#DEE1E7", button: "#0A0B0D", buttonText: "#FFFFFF" },
  blue: { bg: "#0000FF", fg: "#FFFFFF", chip: "rgba(255,255,255,0.22)", button: "#FFFFFF", buttonText: "#0000FF" },
  yellow: { bg: "#FFD12F", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
  cerulean: { bg: "#3C8AFF", fg: "#FFFFFF", chip: "rgba(255,255,255,0.24)", button: "#FFFFFF", buttonText: "#0000FF" },
  lime: { bg: "#B6F569", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
};

/** What a card id in a share link looks like. */
export const isReadId = (k: unknown): k is string => typeof k === "string" && /^[a-z]{2,10}(-[a-z]{1,8})?$/.test(k);

/** Which cards belong on which page: insights explain the market, loan warnings live with Loan Guard. */
export const INSIGHT_KINDS: ReadKind[] = ["premarket", "intraday", "onchain", "gap", "market", "why", "flow", "hint"];
export const MORE_KINDS: ReadKind[] = [...INSIGHT_KINDS, "corp"];
export const LOAN_KINDS: ReadKind[] = ["risk", "weekend"];
