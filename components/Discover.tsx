/** Discover: every stock as a card, with one line for and one against. The whole card opens the stock's page. */
import Link from "next/link";
import StockIcon from "@/components/StockIcon";
import { getDiscover } from "@/lib/discover";
import { stockColors } from "@/lib/stockColors";
import type { CSSProperties } from "react";

export default async function Discover() {
  const list = await getDiscover();
  return (
    <div className="disc">
      {list.map((s) => (
        <Link key={s.symbol} href={`/stocks/${s.symbol.toLowerCase()}`} className="disc-card" style={{ "--c1": stockColors(s.symbol)[0], "--c2": stockColors(s.symbol)[1] } as CSSProperties}>
          <span className="disc-top">
            <span className="logo disc-logo">
              <StockIcon symbol={s.symbol} />
            </span>
            <span className="disc-name">
              <b>{s.name}</b>
              <span>{s.ticker}</span>
            </span>
            {s.price !== undefined && (
              <span className="disc-price num">
                <b>${s.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
                {s.d1 !== undefined && (
                  <span className={Math.abs(s.d1) < 0.0005 ? undefined : s.d1 < 0 ? "down" : "up"}>
                    {Math.abs(s.d1) < 0.0005 ? "" : s.d1 < 0 ? "-" : "+"}
                    {(Math.abs(s.d1) * 100).toFixed(1)}%
                  </span>
                )}
              </span>
            )}
          </span>
          {s.bull && s.bear && (
            <>
              <span className="disc-side bull">
                <b>Bull</b>
                <span>{s.bull}</span>
              </span>
              <span className="disc-side bear">
                <b>Bear</b>
                <span>{s.bear}</span>
              </span>
            </>
          )}
        </Link>
      ))}
    </div>
  );
}
