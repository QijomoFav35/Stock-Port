/** Opens the Stock Port terminal (components/TerminalDrawer.tsx) from anywhere, optionally with a request to run. */
export const TERMINAL_OPEN = "sp:terminal-open";
/** Fired whenever the terminal panel becomes visible, however it was opened. */
export const TERMINAL_SHOWN = "sp:terminal-shown";
export function openTerminal(query?: string) {
  window.dispatchEvent(new CustomEvent<string | undefined>(TERMINAL_OPEN, { detail: query }));
}

/** The text a wallet signs to use the terminal (checked by lib/terminalAuth.ts). Shared so both sides match exactly. */
export const signInMessage = (wallet: string, issuedAt: string, nonce: string) =>
  `Stock Port Terminal sign-in\n\nThis proves you own this wallet. It costs nothing and sends no transaction.\n\nWallet: ${wallet}\nIssued: ${issuedAt}\nNonce: ${nonce}`;
