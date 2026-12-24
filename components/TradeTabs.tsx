"use client";
/** Tabs at the top of Trade. Buy, Sell and Rotate share one page, so moving between them is instant. */
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const TABS = [
  { mode: "buy", href: "/baskets", label: "Buy" },
  { mode: "sell", href: "/baskets?mode=sell", label: "Sell" },
  { mode: "swap", href: "/swap", label: "Swap" },
  { mode: "rotate", href: "/baskets?mode=rotate", label: "Rotate" },
] as const;

export type TradeMode = "buy" | "sell" | "rotate";
export const tradeMode = (m: string | null): TradeMode => (m === "sell" || m === "rotate" ? m : "buy");

export default function TradeTabs() {
  const swap = usePathname() === "/swap";
  const params = useSearchParams();
  const on = swap ? "swap" : tradeMode(params.get("mode"));
  return (
    <nav aria-label="Trade" className="pilltabs">
      {TABS.map((t) => (
        <Link
          key={t.mode}
          href={t.href}
          aria-current={t.mode === on ? "page" : undefined}
          onClick={(e) => {
            if (swap || t.mode === "swap" || e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            const u = new URL(window.location.href);
            u.hash = "";
            for (const k of ["mode", "from", "symbol"]) u.searchParams.delete(k);
            if (t.mode !== "buy") u.searchParams.set("mode", t.mode);
            window.history.pushState(null, "", u);
          }}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
