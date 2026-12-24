/** The looks of the PNL card. Safe to load in the browser. */
export const CARD_STYLES = {
  port: { name: "Port", back: "linear-gradient(120deg, #0000ff 0%, #0000e6 45%, #0a0aa8 100%)", bg: "#0000ff", ink: "#ffffff", soft: "rgba(255,255,255,0.72)", up: "#b8f34a", down: "#ffb3a6", chip: "rgba(255,255,255,0.16)", line: "rgba(255,255,255,0)", water: "#00004d", depth: 0.55, glow: 0.55, sail: "#ffffff", sailOpacity: 0.16, brand: "#ffffff" },
  night: { name: "Night", back: "linear-gradient(120deg, #0a0b0d 0%, #0d1016 60%, #10131a 100%)", bg: "#0d1016", ink: "#ffffff", soft: "rgba(255,255,255,0.62)", up: "#4ade80", down: "#ff7a6b", chip: "rgba(255,255,255,0.12)", line: "rgba(255,255,255,0)", water: "#000000", depth: 0.6, glow: 0.5, sail: "#ffffff", sailOpacity: 0.55, brand: "#ffffff" },
  day: { name: "Day", back: "linear-gradient(120deg, #ffffff 0%, #ffffff 50%, #f3f5ff 100%)", bg: "#ffffff", ink: "#0a0b0d", soft: "#5b616e", up: "#15803d", down: "#dc2626", chip: "#eef0f3", line: "#dee1e7", water: "#dfe5ff", depth: 0.72, glow: 0.42, sail: "#0000ff", sailOpacity: 0.92, brand: "#0000ff" },
} as const;
export type CardStyle = keyof typeof CARD_STYLES;
export const cardStyle = (v: string | null | undefined): CardStyle => (v && Object.hasOwn(CARD_STYLES, v) ? (v as CardStyle) : "port");
