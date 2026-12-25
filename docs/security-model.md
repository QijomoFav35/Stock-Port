# Security model

What can go wrong with Stock Port, who could cause it, and what stops it. Each line names the code that enforces
the rule and, where there is one, the check that proves it (a simulation against live Base state).

Contracts have no owner, no admin key and no upgrade path. They have had internal reviews, not a third-party audit.

## Actors

| Actor | Can | Cannot |
|---|---|---|
| User | Sign txs from their own wallet, fund and withdraw their reserves, revoke agents | Touch anyone else's position |
| Keeper (ours or anyone's) | Call `LoanGuardV2.protect(user)` at any time | Repay unless the user is under their trigger, repay above their target, take more than the capped bounty, move funds anywhere but the user's Aave debt |
| AutoPilot agent | Rebalance a user's AutoPilot vault inside the user's rules | Trade while the market is closed, more than once per interval, outside USDC and the pinned stocks, below NAV minus the user's slippage |
| Spend Agent | Pay an address the user approved, borrowing exactly that USDC | Exceed the per-payment or daily cap, push health under the user's floor, sell or move stock |
| Crew controller (creator wallet or Safe) | Borrow against the crew vault | Exceed the starter debt cap or health floor; a Safe can't be handed back to a wallet |
| Stock Port server | Build unsigned txs, quote prices, run the keeper and agents with their own keys | Sign for a user; every user tx is checked in the browser before the wallet sees it |
| Issuer (Coinbase) | Pause transfers, change the B20 multiplier (split, dividend) | Nothing in our contracts; the app stops new trades instead (see below) |
| MEV searcher | Sandwich a swap | Fill below the min-out every swap carries |
| BasketVault (`contracts/BasketVault.sol`) | Hold stocks credited to a user; buy, sell, rotate and withdraw them when that user calls | Touch any balance but `msg.sender`'s; keep USDC or router allowances between calls; be paused, upgraded or drained by anyone (no owner) |
| BasketSell (`contracts/BasketSell.sol`) | Pull the exact amounts a user signed through Permit2 and sell them for USDC to that user | Use a signature from anyone but the caller; reuse a signature; pay USDC to anyone but the caller; keep stock between calls |

## Risks and protections

### Funds and approvals

| Risk | What stops it | Where | Proof |
|---|---|---|---|
| Unlimited approval drained later | Approvals are for the exact amount, except Permit2 (see below), which is capped at your balance; spenders are an allowlist (router, Aave spoke, our contracts) | `lib/txGuard.ts` `checkApproval` | Unit-checked on every send |
| Swap pays out to someone else | Recipient must be the user; calldata is decoded and checked before signing | `lib/txGuard.ts` `checkSwapCall`, `decodeRouterSwaps` | Every buy, Loop and rotate |
| A swap buys a token the user didn't pick, or swaps don't add up | Decoded swaps must sum to the spend and buy only the chosen stocks | `hooks/useBorrow.ts` buy and borrow | Every Buy and borrow |
| Router approval reused by a different router | Router address pinned in code, not taken from the quote | `lib/aerodrome.ts` `AERODROME_ROUTER` | Live since Dec 5 |
| Permit2 allowance (BasketSell) | Wallets without batching approve Permit2 for **their balance** of a stock, never unlimited, and only when the current allowance is too low. Every sell still needs a fresh Permit2 signature for exact amounts, naming BasketSell, used once | `lib/basketSell.ts` | `npm run basket:sim` (A: sells, B: someone else's signature refused, C: replay refused) |
| Stocks in BasketVault taken by someone else | Every vault call only touches `msg.sender`'s own balance; the vault credits what actually arrived, not what the router reported | `contracts/BasketVault.sol` | `npm run basketvault:sim` (C: a stranger can't sell or withdraw) |
| Vault leg the vault can't trade (o1 route) | Vault sells and rotates are Aerodrome only; a leg that isn't a decoded Aerodrome swap to the user is refused before the wallet opens | `lib/basketVault.ts`, `lib/sellQuote.ts` `aerodromeOnly` | Unit-checked on every send |

### Prices

| Risk | What stops it | Where | Proof |
|---|---|---|---|
| Thin pool, price far off the real share price | Buys refused when the pool is over 2% off the Chainlink NAV | `lib/basketQuote.ts` drift guard | Live |
| Sandwich on a buy | Min-out set from NAV minus slippage (max 3%), not from the pool | `lib/aerodrome.ts`, `contracts/AutoPilot.sol` | `npm run autopilot:sim` |
| Stale NAV (feed stopped) | Feeds older than 4 days are refused on buys and sells | `lib/peg.ts`, quotes | Live |
| Split or issuer pause mid-trade | The onchain corporate-actions registry (`0xC455…6Fe2`) read before every buy, Loop and new deposit; refused when transfers are paused or the multiplier changes within a day | `lib/corporateActions.ts` | Live; status on `/markets` |
| Weekend gap: NAV frozen, pool falls, Monday open liquidates | Weekend health floor 1.5 for new loans; Loan Guard v2 repays early when the 30-min pool TWAP sits 5%+ under frozen NAV | `lib/aave.ts`, `contracts/LoanGuardV2.sol` | `npm run guard2:sim` case B |
| TWAP manipulated to trigger a repay | 30-minute TWAP, drift counted only inside 3% to 30%, effective target capped at 3.0; the worst case is the user's own reserve paying their own debt early | `LoanGuardV2.sol` | `guard2:sim` case C (control, no trigger) |

### Contracts

| Risk | What stops it | Where | Proof |
|---|---|---|---|
| Keeper repays someone who is healthy | `protect()` reverts above the user's trigger | `LoanGuardV2.protect` | `guard2:sim` case C |
| Weekend Stop sells a healthy position | `stop()` reverts outside the weekend window, above the user's floor at the 30-min pool TWAP, and while Loan Guard can still repay | `contracts/WeekendStop.sol` | `npm run stop:sim` cases B, C |
| Weekend Stop dumps the whole position | Half the need on the first step, 30 min between steps, at most 2% of pool depth, capped by the user's withdraw allowance; must lower debt and not lower health | `WeekendStop._size`, `_checkImproved` | `stop:sim` case A |
| Weekend Stop sold into a manipulated pool | Min-out = 30-min TWAP value minus user slippage (max 3%); pool must hold 1,000+ USDC onchain, and the app and our keeper require $50,000+ (all 7 stocks hold $150k to $500k); each step sells at most 2% of the pool; corporate-action registry checked | `WeekendStop._withdrawAndSell` | `stop:sim` case A |
| Keeper drains the reserve via bounty | Bounty 0.5% of the repay, capped at 0.50 USDC, none on a self-call | `LoanGuardV2` `BOUNTY_BPS`, `BOUNTY_CAP` | `guard2:sim` case A |
| Over-borrow from a crew vault | Starter: debt cap 1,000 USDC and health 2.0 (2.5 market closed), Safe mode 1.6 / 2.0 | `contracts/CrewVault.sol` | `npm run vault:sim` (StarterCap) |
| Stranger borrows from a crew vault | Only the controller | `CrewVault` | `vault:sim` (NotController) |
| Vault handed to a fake Safe | `upgradeToSafe` checks threshold and owners, one way only | `CrewVault` | `vault:sim` (NotASafe) |
| Spend Agent overspends | Per-payment and daily caps, payee allowlist, health floor above the guard trigger | `contracts/SpendAgent` | Audit 7 (fixed) |
| StockLoop acts for someone else | `loop()` and `close()` only touch `msg.sender`'s position; Aave allowances are exact and per spender; forwarded signatures are limited to 5 (target, selector) pairs and a front-run of them can't block the call | `contracts/StockLoop.sol` `_authorize` | `npm run loop:sim` cases B, C |
| Loop opens too much leverage | 1.1x to 2x in V2 (the app offers up to 1.9x, fewer on low-limit stocks); borrow in rounds inside 90% of room; final health must be 1.3+ (1.5+ market closed); corporate-action and stale-feed checks onchain | `StockLoop._borrowRounds`, `_checkHealth` | `loop:sim` cases A1, D |
| Loop or Close sandwiched | Every swap min-out = Chainlink NAV minus slippage (max 3%); pool must hold 1,000+ USDC | `StockLoop._buyAndSupply`, `close` | `loop:sim` case A2 |
| Wrong stock, reserve or feed in V2 | Not written in the contract: matched against Aave's own reserve list and price oracle; USDC and unlisted tokens revert | `stockInfo` in `StockLoopV2`, `WeekendStopV2` | `v2:sim` refusals |
| Funds left in StockLoop | Every call ends by sweeping USDC and stock back to the user; nothing held between transactions; no owner | `StockLoop._sweep` | `loop:sim` (0 left) |
| Agent trades while the market is closed | `AutoPilot` reverts in the weekend window and NYSE holidays (to end of 2027) | `contracts/AutoPilot.sol` | `autopilot:sim` |

### Server and agents

| Risk | What stops it | Where |
|---|---|---|
| Paid brief replayed | Each 402 carries a one-time memo / nonce; settled once | `lib/paywall.ts`, `lib/x402.ts` |
| Forged x402 payment | EIP-712 signature checked against USDC's domain, time window, payee, price, nonce and balance before settling | `lib/x402.ts` `settleX402` |
| RPC key abuse | Key server-only, `/api/rpc` locked to our origin, rate limits | `app/api/rpc`, `lib/rateLimit.ts` |
| Restricted-region users | Trading refused for US and UK by IP, plus a non-US attestation | `lib/geo.ts`, `middleware.ts` |
| Keeper or agent key leak | Keys live only in server env; each has its own key and can only do what its contract allows | Render env |
| Our keeper is down | `protect()` and `WeekendStop.stop()` are open to anyone and pays a bounty, so other keepers can step in | `LoanGuardV2` |

## Known gaps

- No Foundry unit tests yet; contract checks are simulations against live Base state (`npm run guard2:sim`,
  `vault:sim`, `autopilot:sim`, `stop:sim`).
- Weekend Stop sells stock at the weekend pool price; if Monday opens higher, the user sold below it. That is the cost of not
  being liquidated at a 5-10% penalty.
- `StockLoop` and `WeekendStop` read the corporate-actions registry `0xC455…6Fe2` onchain (`assertStable`); Loan Guard and
  Spend Agent don't. The registry is not ours and its source is not verified on Basescan. If it reverts, Loop, Close and
  Weekend Stop pause; the plain Repay tab on `/borrow` (repay and withdraw on the Aave spoke) does not use it and stays open.
- Loan Guard v2: when a repay uses the whole reserve, the keeper bounty for that call is 0.
- `AutoPilot` (deployed Nov 27) is pinned to older Aerodrome pools, which are thinner than the pools the app uses.
