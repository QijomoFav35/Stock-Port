"use client";
/** Tabs at the top of Trade. Buy, Sell and Rotate share one page, so moving between them is instant. */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTr } from "@/components/LangProvider";

const TABS = [
  { mode: "buy", href: "/baskets", label: "Buy" },
  { mode: "sell", href: "/baskets?mode=sell", label: "Sell" },
  { mode: "swap", href: "/swap", label: "Swap" },
  { mode: "rotate", href: "/baskets?mode=rotate", label: "Rotate" },
  { mode: "perps", href: "/perps", label: "Perps" },
] as const;

export type TradeMode = "buy" | "sell" | "rotate";
export const tradeMode = (m: string | null): TradeMode => (m === "sell" || m === "rotate" ? m : "buy");

export default function TradeTabs() {
  const tr = useTr();
  const path = usePathname();
  const own = path === "/swap" ? "swap" : path === "/perps" ? "perps" : undefined;
  const params = useSearchParams();
  const on = own ?? tradeMode(params.get("mode"));
  return (
    <nav aria-label={tr("Trade")} className="pilltabs">
      {TABS.map((t) => (
        <Link
          key={t.mode}
          href={t.href}
          prefetch
          aria-current={t.mode === on ? "page" : undefined}
          onClick={(e) => {
            if (own || t.mode === "swap" || t.mode === "perps" || e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            const u = new URL(window.location.href);
            u.hash = "";
            for (const k of ["mode", "from", "symbol"]) u.searchParams.delete(k);
            if (t.mode !== "buy") u.searchParams.set("mode", t.mode);
            window.history.pushState(null, "", u);
          }}
        >
          {tr(t.label)}
        </Link>
      ))}
    </nav>
  );
}

const TITLES: Record<string, string> = { buy: "Buy stock baskets.", sell: "Sell stocks for USDC.", rotate: "Rotate between baskets." };

/** The heading follows the tab, so it always names the task. */
export function TradeTitle() {
  const tr = useTr();
  return <>{tr(TITLES[tradeMode(useSearchParams().get("mode"))]) ?? tr(TITLES.buy)}</>;
}
