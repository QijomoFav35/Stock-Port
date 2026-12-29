/**
 * What the MCP server's commands do, in one line each: for Docs, the AI Agents page and /AGENTS.md. The full
 * descriptions and inputs live in app/api/mcp/route.ts, which doesn't build when a command is missing on either side.
 */
export const TOOL_GROUPS = [
  {
    title: "Read",
    note: "Nothing to sign.",
    tools: [
      ["stockport_markets", "Pool price, reference price, gap and depth of every stock, and whether US markets are open"],
      ["stockport_scan", "Baskets ranked right now by gap risk, yield and depth"],
      ["stockport_baskets", "Every themed basket and its weights"],
      ["stockport_stats", "Public usage of Stock Port on Base"],
    ],
  },
  {
    title: "Trade and borrow",
    note: "Free. Returns unsigned transactions for your own wallet to sign.",
    tools: [
      ["stockport_buy_stock", "Buy one stock with USDC"],
      ["stockport_buy_basket", "Buy a basket with USDC"],
      ["stockport_sell", "Sell a stock or basket for USDC, 1 to 100 percent"],
      ["stockport_loan", "Loan status, or borrow USDC against stocks, add collateral or repay"],
      ["stockport_loan_guard", "Loan Guard status, or turn it on, fund it or withdraw"],
      ["stockport_spend", "Pay an approved address by borrowing against stocks, inside limits the owner set onchain"],
    ],
  },
  {
    title: "Paid data",
    note: "The commands are free. The data has a price per request.",
    tools: [
      ["stockport_paid_services", "Every paid service with its price, address, inputs and an example answer"],
      ["stockport_gap_brief_offer", "Payment details to pay for one service through the Spend Agent"],
    ],
  },
] as const;

export type ToolName = (typeof TOOL_GROUPS)[number]["tools"][number][0];
/** Breaks the build when the server's commands and this list differ. */
export type SameTools<T extends string> = [T] extends [ToolName] ? ([ToolName] extends [T] ? true : never) : never;
