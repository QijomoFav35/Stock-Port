# Stock Port

Borrow USDC against your tokenized stocks on Base, and let agents protect and rotate your bag inside rules you set onchain.

Live at **https://www.stockport.pro**

- **Borrow:** deposit NVDAc, AAPLc, MSFTc, GOOGLc, AMZNc, METAc, TSLAc or SPCXc on Aave V4 and borrow USDC in one tx.
- **Loan Guard:** you fund a USDC reserve and set your triggers. The Guard Agent watches every Aave V4 stock loan, projects
  health at the Monday open from live pool prices, and calls `protect()` to repay before liquidation. A higher trigger
  applies from Friday 20:00 UTC to Monday 01:00 UTC and on NYSE holidays, when NAV is frozen.
- **AutoPilot:** program your bag (rotate into the 7-day leader, cut losers, at most one move every N days). In Tap mode
  you approve each move. In Auto mode an agent trades your deposit inside limits the contract enforces.
- **Baskets:** buy Big 7, AI Bubble, IPO Szn, Port Elon or Crypto Bros from $5, or rotate between them in one tx.
- **/stats:** every Stock Port tx, found onchain by its ERC-8021 Builder Code. Don't trust, verify.

Not available in the US, UK or other restricted regions. Tokenized stocks track a reference price and grant no
shareholder rights.

## Why weekends matter

Tokenized stocks trade onchain 24/7, but the real stock market does not. From December 6, 2026 US stocks trade
23 hours a day, 5 days a week, so the weekend is the one big gap left.

1. **On weekends the app is extra careful.** The market is closed and prices can jump when it opens. So while the market
   is closed, new loans must keep a bigger safety cushion: health 1.5 instead of 1.3. You can borrow a bit less
   against the same stock than on a weekday.
2. **On weekends the app may refuse a buy.** The official reference price (Chainlink NAV) stays at Friday's close. If the
   onchain price has moved too far from it, the app stops the buy so you don't overpay. New stock bought with
   Buy and borrow also counts as collateral at the lower of its reference value and the USDC you paid.
3. **Loan Guard watches over the gap.** It projects your loan's health at the Monday open and repays from your own
   USDC reserve before liquidation, with a higher trigger while the market is closed.

## Contracts

Both have no owner, no admin key and no upgrade path. Both are deployed on Base with source verified on Basescan:

- LoanGuard: [0xF04B9E6ec8DF41C9445a658b7b69A08E91F19164](https://basescan.org/address/0xF04B9E6ec8DF41C9445a658b7b69A08E91F19164#code)
- AutoPilot: [0x08Fe7734de2C6EF29766a281ce2e1BA0106fF299](https://basescan.org/address/0x08Fe7734de2C6EF29766a281ce2e1BA0106fF299#code)

| Contract | What it enforces |
| --- | --- |
| `contracts/LoanGuard.sol` | Anyone can call `protect(user)`, but it only repays that user's Aave V4 debt from their own reserve, only below their trigger, only up to their target health. Withdraw anytime. |
| `contracts/AutoPilot.sol` | Only the agent you pick can trade, only USDC to the stocks fixed at deploy and back, one pinned pool per stock, sells then buys with each stock once, at most one rebalance per day (or your interval), never while markets are closed, every swap within your slippage cap (max 3%) of Chainlink NAV. `exit()` returns everything. |

Simulations against live Base state (no deploy, no funds):

```bash
npm run guard:build && npm run guard:sim
npm run autopilot:build && npm run autopilot:sim
```

## Safety in the app

- `lib/txGuard.ts`: every call is checked before the wallet opens. Exact approvals only (never infinite), known contracts
  only, Aerodrome buys must pay out to your wallet with a Chainlink-based minimum.
- `lib/peg.ts`, `lib/pegHealth.ts`: buys pause when a pool trades more than 2% off its Chainlink NAV.
- `lib/aave.ts` `minHealthNow()`: new loans need health 1.3, or 1.5 while the US market is closed (`lib/marketClock.ts`).
- `hooks/useBorrow.ts`: Buy and borrow checks each buy's guaranteed minimum against the reference price and counts new
  stock at the lower of NAV value and USDC paid.
- `next.config.ts`: Content-Security-Policy and other security headers on every response.
- `lib/sponsorPolicy.ts`: gas sponsorship only for calls into Stock Port's own routes, with gas caps.
- `middleware.ts`, `lib/geo.ts`, `lib/rateLimit.ts`: country check on every request, per-IP rate limits.
- `/api/rpc`: read-only RPC proxy, so the RPC key never reaches the browser.
- Swaps use Aerodrome Slipstream directly. o1 and 0x routes are off unless `NEXT_PUBLIC_ENABLE_AGGREGATOR_ROUTES=1`.

## Run

```bash
cp .env.example .env.local
npm install
npm run dev
```

Deploy and rollback steps, env vars and cron jobs: `docs/LAUNCH.md`.
