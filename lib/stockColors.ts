/** Main and second color of each company's logo, for soft tints behind it. Black logos get the gray they reflect. */
const COLORS: Record<string, [string, string]> = {
  NVDAc: ["#76b900", "#b5dc5a"],
  AAPLc: ["#8e96a3", "#c9ced6"],
  MSFTc: ["#00a4ef", "#ffb900"],
  GOOGLc: ["#4285f4", "#fbbc05"],
  AMZNc: ["#ff9900", "#ffc766"],
  METAc: ["#0082fb", "#7db9ff"],
  TSLAc: ["#e31937", "#ff8a98"],
  SPCXc: ["#4a5f82", "#a9b9d3"],
  ANTc: ["#a08a72", "#dccbb8"],
  MSTRc: ["#d9232e", "#ffa36b"],
  CRCLc: ["#8667b0", "#7fd6cf"],
  SNDKc: ["#e01e26", "#ff9d7a"],
  NFLXc: ["#e50914", "#ff8a8f"],
  ORCLc: ["#c74634", "#f0a595"],
  PLTRc: ["#6b7280", "#c5cad3"],
  AMDc: ["#7a808a", "#cdd2d9"],
  NOWc: ["#2f8f4e", "#8fe39a"],
  INTCc: ["#2b66b1", "#7fd0ff"],
};
/** Black or white text, whichever reads better on this color. */
export function textOn(hex: string): "#0a0b0d" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) > (l + 0.05) / 0.0535 ? "#ffffff" : "#0a0b0d";
}
export const stockColors = (symbol: string): [string, string] => COLORS[symbol] ?? ["#3c8aff", "#b9d2ff"];
