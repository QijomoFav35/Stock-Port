/** Opens the Stock Port terminal (components/TerminalDrawer.tsx) from anywhere, optionally with a request to run. */
export const TERMINAL_OPEN = "sp:terminal-open";
export function openTerminal(query?: string) {
  window.dispatchEvent(new CustomEvent<string | undefined>(TERMINAL_OPEN, { detail: query }));
}
