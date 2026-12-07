/** Market read cards: shared types and the color for each signal (Base palette). Client-safe, no server imports. */

export type ReadKind = "flow" | "aave" | "port" | "now" | "backed" | "gap" | "risk" | "corp" | "mood" | "hot" | "rotation" | "weekend" | "fear" | "earn";
export type ReadTone = "green" | "red" | "white" | "blue" | "yellow" | "cerulean" | "lime";

export type ReadCard = {
  kind: ReadKind;
  tone: ReadTone;
  tag: string;
  headline: string;
  line: string;
  source: string;
  /** Ready-to-post text for X, without the link (the link is added when sharing). */
  share: string;
  /** Fear & Greed value 0..100, drawn as a meter. */
  meter?: number;
  cta?: { href: string; label: string };
};

export const READ_KINDS: ReadKind[] = ["flow", "aave", "port", "now", "backed", "gap", "risk", "corp", "mood", "hot", "rotation", "weekend", "fear", "earn"];

export const TONES: Record<ReadTone, { bg: string; fg: string; chip: string; border?: string; button: string; buttonText: string }> = {
  green: { bg: "#66C800", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
  red: { bg: "#FC401F", fg: "#FFFFFF", chip: "rgba(255,255,255,0.22)", button: "#FFFFFF", buttonText: "#FC401F" },
  white: { bg: "#FFFFFF", fg: "#0A0B0D", chip: "#EEF0F3", border: "#DEE1E7", button: "#0A0B0D", buttonText: "#FFFFFF" },
  blue: { bg: "#0000FF", fg: "#FFFFFF", chip: "rgba(255,255,255,0.22)", button: "#FFFFFF", buttonText: "#0000FF" },
  yellow: { bg: "#FFD12F", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
  cerulean: { bg: "#3C8AFF", fg: "#FFFFFF", chip: "rgba(255,255,255,0.24)", button: "#FFFFFF", buttonText: "#0000FF" },
  lime: { bg: "#B6F569", fg: "#0A0B0D", chip: "rgba(10,11,13,0.10)", button: "#0A0B0D", buttonText: "#FFFFFF" },
};

/**
 * On the page the cards sit under the trade desk, so they use a light tint of each color with the full color kept
 * on the tag. Saved and shared images keep the bright TONES above so they stand out in a feed.
 */
export const CALM_TONES: Record<ReadTone, { bg: string; fg: string; chip: string; chipText: string; border: string; button: string; buttonText: string }> = {
  green: { bg: "#F0F9E6", fg: "#0A0B0D", chip: "#66C800", chipText: "#0A0B0D", border: "#D9EFC2", button: "#0A0B0D", buttonText: "#FFFFFF" },
  red: { bg: "#FFF1EE", fg: "#0A0B0D", chip: "#FC401F", chipText: "#FFFFFF", border: "#FDD5CC", button: "#0A0B0D", buttonText: "#FFFFFF" },
  white: { bg: "#FFFFFF", fg: "#0A0B0D", chip: "#EEF0F3", chipText: "#0A0B0D", border: "#DEE1E7", button: "#0A0B0D", buttonText: "#FFFFFF" },
  blue: { bg: "#F0F0FF", fg: "#0A0B0D", chip: "#0000FF", chipText: "#FFFFFF", border: "#D6D6FF", button: "#0000FF", buttonText: "#FFFFFF" },
  yellow: { bg: "#FFF9E0", fg: "#0A0B0D", chip: "#FFD12F", chipText: "#0A0B0D", border: "#FBEBB0", button: "#0A0B0D", buttonText: "#FFFFFF" },
  cerulean: { bg: "#EEF5FF", fg: "#0A0B0D", chip: "#3C8AFF", chipText: "#FFFFFF", border: "#D3E4FF", button: "#0A0B0D", buttonText: "#FFFFFF" },
  lime: { bg: "#F5FDEB", fg: "#0A0B0D", chip: "#B6F569", chipText: "#0A0B0D", border: "#E1F6C6", button: "#0A0B0D", buttonText: "#FFFFFF" },
};

export function isReadKind(k: unknown): k is ReadKind {
  return typeof k === "string" && (READ_KINDS as string[]).includes(k);
}
