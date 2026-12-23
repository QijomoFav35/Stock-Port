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
};
export const stockColors = (symbol: string): [string, string] => COLORS[symbol] ?? ["#3c8aff", "#b9d2ff"];
