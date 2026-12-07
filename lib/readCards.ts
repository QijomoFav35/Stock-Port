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

export function isReadKind(k: unknown): k is ReadKind {
  return typeof k === "string" && (READ_KINDS as string[]).includes(k);
}
