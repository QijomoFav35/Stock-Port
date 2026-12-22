/** The More menu, one list for desktop and phones, so every page sits in the same group in both places. */
import type { IconName } from "@/lib/icons";
import type { Key } from "@/lib/i18n";

/** phoneOnly: already in the desktop top bar. */
export type MenuItem = { href: string; label: Key; icon: IconName; phoneOnly?: boolean };

export const MENU: { title: Key; items: MenuItem[] }[] = [
  {
    title: "menu.money",
    items: [
      { href: "/dashboard", label: "nav.loan", icon: "ph-squares-four", phoneOnly: true },
      { href: "/dashboard/swap", label: "nav.swap", icon: "ph-arrows-left-right" },
      { href: "/dashboard/activity", label: "nav.activity", icon: "ph-clock" },
    ],
  },
  {
    title: "menu.do",
    items: [
      { href: "/communities", label: "nav.crews", icon: "ph-sparkle" },
      { href: "/agent", label: "nav.agents", icon: "sp-agent" },
    ],
  },
  {
    title: "menu.learn",
    items: [
      { href: "/learn", label: "nav.learn", icon: "ph-book" },
      { href: "/docs", label: "nav.docs", icon: "ph-info" },
      { href: "/stats", label: "nav.stats", icon: "ph-eye" },
      { href: "/next", label: "nav.next", icon: "ph-arrow-up-right" },
    ],
  },
];

const ALL = MENU.flatMap((g) => g.items);

/** The menu item this page belongs to: the longest match, so /dashboard/swap never also lights up Dashboard. */
export function menuHref(path: string): string | undefined {
  if (path === "/agents") return "/agent";
  return ALL.filter((m) => path === m.href || path.startsWith(m.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
