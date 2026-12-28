"use client";
/** The buy and sell boxes of a stock page, with the wallet code they need. Loaded by StockTrade when someone trades. */
import WalletContext from "@/components/WalletContext";
import PortCard from "@/components/PortCard";
import SellCard from "@/components/SellCard";
import type { Basket } from "@/lib/baskets";
import type { StockInfo } from "@/components/BasketDesk";

export default function StockTradeIsland({ side, stock, basket, geoBlocked, halted }: { side: "buy" | "sell"; stock: StockInfo; basket: Basket; geoBlocked: boolean; halted?: boolean }) {
  return (
    <WalletContext>
      {side === "buy" ? (
        <PortCard geoBlocked={geoBlocked} basket={basket} stock={stock.symbol} price={stock.nav} halted={halted} />
      ) : (
        <SellCard geoBlocked={geoBlocked} basket={basket} stocks={{ [stock.symbol]: stock }} initialSymbol={stock.symbol} only />
      )}
    </WalletContext>
  );
}
