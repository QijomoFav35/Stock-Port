/** Day or night. The cookie lets the server draw the right one at once. Everyone starts on night (Ace, Dec 29), and can switch in the footer. */
export type Theme = "day" | "night";
export const THEME_COOKIE = "sp_theme";
/** The color phones give the bar around the page. */
export const PAGE_COLOR: Record<Theme, string> = { day: "#ffffff", night: "#15202b" };
