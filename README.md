# Stock Port

**Your terminal for Tokenized Stocks on Base. Buy your first stock from $1, earn on what you hold, borrow without selling, and put your agents and your crew to work, in one simple app.**

> **[Open the live app](https://www.stockport.pro)** · **[Onchain stats](https://www.stockport.pro/stats)**: every Stock Port tx, found by its Builder Code, no wallet needed.
> **[Markets](https://www.stockport.pro/markets)**: every stock you can borrow against, with live rates and limits, no wallet needed.
> **[Watch the demo video](https://x.com/emelucrypto/status/2130257821992104123)**: the 90-second demo, posted on X.

Tokenized stocks are becoming one of the biggest stories in crypto, but using them today means juggling Aave, DEX pools,
price feeds and wallets. Stock Port puts it all behind one clean front door, like an airport terminal: every gate is a
different thing you can do with your stocks.

| Gate | What you do there |
|---|---|
| **Stock Port Terminal** | Type what you want ("buy $10 of Big 7", "sell 50% of my AI Bubble") and get a ready trade card to confirm. Common requests are parsed with no AI at all; the rest go to Gemini with Groq as fallback. The AI only builds unsigned trades inside fixed limits ($1 to $500), and your wallet still signs every one |
| **Baskets** | Buy Big 7, AI Bubble, IPO Szn, Port Elon or Crypto Port from $1, or rotate between them. Wallets that can't batch use the Basket Vault: buy, sell or rotate a whole basket in 1 signature + 1 tx instead of one per stock |
| **Dust Sweep** | Sweep small token balances into a basket: every dust token sold for USDC and the basket bought, in one confirm on batching wallets |
| **Earn** | Lend USDC to stock borrowers on Aave. To earn Aave's rewards on stocks themselves, deposit them on Borrow and leave the loan at $0 |
| **Borrow + Loan Guard** | Borrow USDC against your stocks without selling. A guard repays before a weekend gap can liquidate you |
| **Stock perps** (/perps) | Go long or short on 18 stocks with USDC, market and limit orders, take profit and stop loss, 1x to 5x. Orders go to Veranta (formerly Avantis) on Base, signed by a browser key that can trade but not withdraw. Works for connected, email and smart wallets. 0.05% fee on open and close |
| **Loop** (/loop) | Go long one stock with borrowed USDC in one transaction in any wallet (StockLoop contract): buy, deposit on Aave, borrow USDC, buy more, deposit. Wallets that don't bundle sign 2 permits first. Close in one transaction by selling just enough stock to repay. 0.3% fee |
| **Spend Agent** | Give an AI agent a USDC budget backed by your stocks, inside limits set onchain |
| **Communities** (/communities) | A memecoin community picks a basket and turns its fees into a shared stock treasury |
| **Market insights** | Why stocks are moving, from SEC filings, headlines, live prices and Base trades, and what past closing prices suggest |

### The gate we went deepest on: the weekend gap

Tokenized stocks trade onchain 24/7. The real market does not. From Friday's close to Monday's open the reference
price is frozen, and when the market opens the price can jump. An Aave loan against a stock that gaps down on Monday
gets liquidated before its owner wakes up.

For anyone who borrows, Stock Port is built around that gap:

1. **Borrow.** Deposit NVDAc, AAPLc, MSFTc, GOOGLc, AMZNc, METAc, TSLAc or SPCXc on Aave V4 and borrow USDC in one tx.
2. **Loan Guard.** You fund a small USDC reserve and set two triggers. `protect()` repays from *your own* reserve
   whenever your Aave health is under your trigger. From Friday 20:00 UTC to Monday 01:00 UTC and on NYSE holidays a
   stricter weekend trigger applies, so the guard steps in earlier on the last NAV print, before the Monday open.
   **v2 also watches the pools.** While NAV is frozen, if the 30-minute Aerodrome TWAP of a stock you borrow against
   sits 5% or more under its last NAV (you can set 3% to 30%), the guard treats your loan as that much weaker and repays
   early, before Monday's open prints the gap. Anyone can call `protect()` and earns a small bounty from your reserve
   (0.5%, capped at $0.50), so keepers outside Stock Port have a reason to save your loan too.
3. **Rules in the contract, not in our server.** The guard can only repay your debt from your reserve. It can't
   withdraw, trade, or touch anyone else. You can withdraw any time.

Not available in the US, UK or other restricted regions. Tokenized stocks track a reference price and grant no
shareholder rights.

## Why this needs Base

| Base piece | How Stock Port uses it |
|---|---|
| **Coinbase tokenized stocks** (`TSLAc`, `NVDAc`, ...) | The collateral. Stock list, decimals and NAV feeds come from Coinbase's Tokenized Stocks API |
| **Aave V4 stock market** (Spoke `0x1790…7B8D`) | Supply stock as collateral, borrow USDC, repay. Loan Guard and Spend Agent act on the same position |
| **Chainlink stock NAV feeds** | Every buy has a minimum output set from NAV, buys pause when a pool trades over 2% off NAV, and new stock counts at the lower of NAV value and USDC paid |
| **Aerodrome Slipstream** | Spot swaps straight on the pool, no aggregator, payout always to your wallet |
| **Builder Codes (ERC-8021)** | Attached to every tx per call. `/stats` finds Stock Port activity onchain by this code, so our numbers can be checked |
| **Base Account** | Passkey smart wallet, so a first-time user can borrow without installing an extension |

Two things we learned building it, which shaped the design:

- **The reference price stops on weekends, but the pool price doesn't.** So a weekend loan can't rely on NAV alone.
  New loans need health 1.5 instead of 1.3 while the market is closed, Loan Guard uses a stricter weekend trigger,
  the Guard Agent shows where pool prices point for Monday, and buys are refused when the pool drifts too far from NAV.
- **A `dataSuffix` set on the wallet config never reaches connected-wallet txs** (wagmi #5248). Builder Codes are
  attached to each call instead, or most txs would be invisible to `/stats`.

## Contracts

All deployed on Base. No owner, no admin key, no upgrade path.

| Contract | What it enforces |
|---|---|
| [LoanGuardV2](https://basescan.org/address/0x571269748e9D20295710d018F42467bD826E8e22#code) | Anyone may call `protect(user)`, but it only repays that user's Aave V4 debt from their own reserve, only below their trigger (or on a weekend pool-TWAP drift under frozen NAV), only up to their target health. The caller earns 0.5% of the repay, capped at $0.50. Withdraw any time |
| [SpendAgent](https://basescan.org/address/0xf304372D6D1212Dc61e1F1d6d84604179084cebD#code) | An AI agent you pick can pay approved addresses by borrowing exactly that amount against your stocks. Per-payment and daily caps, health floor kept above your guard trigger, no function that sells or moves stock |
| [AutoPilot](https://basescan.org/address/0x08Fe7734de2C6EF29766a281ce2e1BA0106fF299#code) | Only your chosen agent trades, only between USDC and the stocks fixed at deploy, at most one rebalance per interval, never while the market is closed, each swap within your slippage cap of NAV. `exit()` returns everything |
| [Crews](https://basescan.org/address/0xD321f682c743dEC488361866273f3e42f37Cd80c#code) | A community registers onchain and picks a basket. Records membership only, never holds tokens |
| [WeekendStop](https://basescan.org/address/0xcD8fE628434Fda6752765Fb38a10B43d2Da38CeC#code) | Anyone may call `stop(user)`, but only from Friday 20:00 UTC to Monday 01:00 UTC and on NYSE holidays, only when the user's health at the stock's 30-minute pool price is under their floor, and only if Loan Guard has nothing left to repay. It withdraws just enough of that one stock (half the need on the first step, 30 min between steps, at most 2% of the pool), sells it within the user's slippage of the TWAP, repays their Aave debt and sends any rest back. The call must leave debt lower and health no worse. Caller bounty 0.5%, capped at $0.50 |
| [StockLoop](https://basescan.org/address/0x90ce2414d4e333160AF5Df84e7Af56fe0066e750#code) | `loop()` and `close()` act only for `msg.sender`, inside exact Aave borrow/withdraw allowances. Forwards only the user's own permit signatures (Aave position managers, Taker allowances, USDC permit). 1.5x (2x no longer passes the health floor since Aave lowered its limits), final health 1.3+ (1.5+ market closed), swaps at NAV minus max 3% slippage, corporate-action and stale-feed checks, sweeps everything back. No owner |
| StockLoopV2 and WeekendStopV2 (`contracts/`, not deployed yet) | Same rules and functions as the first versions. Stocks, reserve ids and price feeds are read from Aave, so every stock Aave lists works. Loop takes 1.1x to 2x; Weekend Stop uses the stock's own collateral factor. Dry run: `npm run v2:build && npm run v2:sim` |
| [BasketVault](https://basescan.org/address/0x90908150d7d5DcE9E313670216e4d1E0d85296Fd#code) | Holds basket stocks credited to each user. `buy`, `sell`, `rotate` and `withdraw` touch only `msg.sender`'s own balance, credit what actually arrived, pay USDC only to the caller and keep no allowances between calls. Withdraw to your wallet any time |
| [BasketSell](https://basescan.org/address/0x35DD1F02e6E1fe942e39ACe57e216F617CB7A5ea#code) | Sells several stocks for USDC in one tx from one Permit2 signature. The signer is always `msg.sender`, USDC goes only to them, each signature works once |
| [CrewVaultFactory](https://basescan.org/address/0x1c1A8e83fE3162D6344E62c0D102e6Da835FC990#code) | One vault per crew, opened in one tx by the crew's creator, no Safe needed. Starter vaults borrow up to 1,000 USDC at health 2.0 or more (2.5 while the market is closed). `upgradeToSafe` hands control to the crew's Safe for good and lifts the cap. Anyone can call `claimFees` to pull the crew coin's Clanker fees into the vault, where they buy the basket |

Simulations against live Base state (no deploy, no funds):

```bash
npm run guard2:build && npm run guard2:sim
npm run vault:build && npm run vault:sim
npm run autopilot:build && npm run autopilot:sim
npm run stop:build && npm run stop:sim
npm run basket:build && npm run basket:sim
npm run basketvault:build && npm run basketvault:sim
```

### Real runs on Base mainnet

Every one of these is a real transaction from the app, signed in a normal wallet, tagged with our Builder Code.

| What | Size | Transaction |
|---|---|---|
| Earn: lend USDC | $5 | [tx](https://basescan.org/tx/0x9436ad20a844086c9e43c609d2bc15b699b64ab9a9d7c020d8f8d191d42f5305) |
| Earn: withdraw | $1 | [tx](https://basescan.org/tx/0x4f7e13225e10ac0697aa5350a18c1c79114423e0476f58638c9cf0a2959b393e) |
| Earn: lend with a permit (1 signature + 1 tx) | $1 | [tx](https://basescan.org/tx/0x7583168d47d5bdb2df9f40920c724caebdd3f4e64913aad8287dcbc47230a7fb) |
| Buy a basket (Big 7, all 7 stocks in one tx) | $5 | [tx](https://basescan.org/tx/0x30afa5d79bd92ebd12a37046d052440d92618bd116f8c25275579cd3aacbe979) |
| Buy NVDAc, deposit it and borrow USDC | $15 / $5 | [tx](https://basescan.org/tx/0x5e0b0918c461d022c1ec6eb9045b52912e4352a57a371db2cdcbe08243b06ddb) · [tx](https://basescan.org/tx/0xb97d440643699097088b63da48d3c6a6ca2d8b3fced369ab3ba9c9a710357963) |
| Loan Guard reserve funded | $1 | [tx](https://basescan.org/tx/0xd98d08666b5fca8f44f62d1e90fd2ab84de83fadaa3d72fe9180dbdac54935b5) |
| Spend Agent pays, borrowing against stock | $1 | [tx](https://basescan.org/tx/0xcac63b7737e523cf26516293c1c270d0eed6cf0dc8113f6b81250e375cb32818) |
| Weekend Stop armed on NVDAc | floor 1.4 | [tx](https://basescan.org/tx/0xfdb32b866e88f1b418799ecb2c8528d1a1d15651d7281cb34e44b3038a2b18ac) |
| Loop 1.5x on NVDAc (one tx, StockLoop) | $3 | [tx](https://basescan.org/tx/0x32743bdf16f76b579028b5293455b71524a42a7847be57c812926c90f43e6178) |
| Close position with the stock: whole $7.50 loan repaid, rest of the NVDAc back (one tx) | full | [tx](https://basescan.org/tx/0x3f838d5c2ad44888a62b7276561409ac9ce790b013527b68b9c3d18b86813ec6) |

**Bankr:** "borrow against my stocks" and "guard my loan" also work from Bankr, via `/bankr/skill.md`.

## Safety in the app

- `lib/txGuard.ts`: every call is checked before the wallet opens. Exact approvals only (never infinite), known contracts only. The one exception: on wallets without batching, Basket Sell approves Permit2 for your balance of a stock (still never unlimited), and every sell needs a fresh one-time Permit2 signature for exact amounts.
  A basket buy is one Aerodrome Slipstream V3 `multicall`, and every swap inside it is decoded and checked (USDC in, stock out, to the user, min-out from the Chainlink feed).
  Dust Sweep sells go through the 0x AllowanceHolder, approved for exactly the dust being sold and never USDC or stocks.
- `lib/aave.ts` `minHealthNow()`: new loans need health 1.3, or 1.5 while the US market is closed.
- `middleware.ts`, `lib/geo.ts`, `lib/rateLimit.ts`: country check and per-IP rate limits on every request.
- `/api/rpc`: read-only RPC proxy, so the RPC key never reaches the browser. The browser falls back to the public Base RPC.
- Stock Port Terminal: a wallet signature (no balance needed) starts a 24-hour session (signed cookie), with daily AI limits per wallet and in total, cached answers and per-IP rate limits. Questions stay on Stock Port topics.
- `next.config.ts`: Content-Security-Policy and security headers on every response.

## For AI agents: Stock Port MCP server

`https://www.stockport.pro/api/mcp` is a public MCP server (Streamable HTTP, no API key). Point any MCP-capable
agent at it (coding agents, Bankr, OpenClaw...).

| Tool | What it returns |
|---|---|
| `stockport_markets` | Pool price vs NAV, gap %, pool depth, market open or closed |
| `stockport_scan` | Baskets ranked now by gap risk, Aave reward, past return and pool depth |
| `stockport_baskets` | Themed baskets and their weights |
| `stockport_buy_basket` | Unsigned txs to buy a basket with USDC on Aerodrome, min-out from Chainlink |
| `stockport_buy_stock` | Unsigned txs to buy one stock with USDC, refused when the pool is past the slippage |
| `stockport_sell` | Unsigned txs to sell a stock or a basket from the wallet for USDC, exact approvals |
| `stockport_loan` | Aave V4 loan status, or unsigned txs to borrow, top up, repay |
| `stockport_loan_guard` | Loan Guard status, or unsigned txs to arm, fund, withdraw |
| `stockport_spend` | The Spend Agent payment tx (borrow and pay, never sell) |
| `stockport_gap_brief_offer` | Price and memo for the paid gap brief below |
| `stockport_stats` | Public usage counted by Builder Code |

`/openapi.json` lists the paid brief in the format x402scan and other agent directories read. `npm run agent:sim` builds
one-stock buys and sells through the MCP server and runs them on live Base state without signing. `npm run check-hours`
checks the NYSE clock behind every market label.
`npm run check-phones -- http://localhost:3000` opens the site on iPhone and Android models with the keyboard up, in
Safari's engine and Chrome. Run it before merging anything people see on a phone. The phone lab (`.github/workflows/phone-lab.yml`) goes further: on every push to a `fix/`, `feat/` or `test/` branch GitHub
opens the site on Apple's iPhone simulator with Safari and on an Android emulator with Chrome, taps, types, swipes and
checks that nothing jumps. Pictures and films are at the bottom of each run in the Actions tab. `npm run check-ideas`
tests the lines
in the home page's box.

`npm run check-bridge` tests the safety check of the bridge on the other networks with real transactions and tampered
ones. `npm run check-bridge-live` asks for a real price into and out of every network and reads each answer; nothing is
sent.

`npm run check-solana` tests the safety check of the Solana bridge with real transactions and tampered ones.
`npm run check-orders` tests how the chat reads orders: whole sentences only, never a guessed amount.
`npm run check-light` (with the built site running) fails if a read-only page downloads wallet code.

The server never holds keys or sends anything. Every tx carries the Stock Port Builder Code, and the agent's wallet
signs after the user approves. Not for persons in the US, UK or other restricted regions.

## For AI agents: a paid API, standard x402 or stock-backed

`GET /api/brief` is the Monday gap brief: pool price vs NAV for every Stock Port stock, ranked by gap risk.
Ask without payment and you get `402 Payment Required` with two ways to pay:

**Standard x402 (any x402 client).** The 402 carries the x402 v1 body (`accepts`, scheme `exact`, USDC on Base) and
the v2 `PAYMENT-REQUIRED` header. Sign an EIP-3009 `TransferWithAuthorization` and retry with `PAYMENT-SIGNATURE` (v2)
or `X-PAYMENT` (v1). Stock Port verifies it, Coinbase's facilitator settles it when `CDP_API_KEY_ID` and
`CDP_API_KEY_SECRET` are set (Stock Port settles it itself otherwise), and the answer comes with `PAYMENT-RESPONSE`.

**Stock-backed (Spend Agent).** Pay with `SpendAgent.spend(user, payTo, amount, memo)` using the `spendAgent` block
of the 402: the agent borrows exactly that USDC against the user's stocks on Aave V4 and pays, in one tx, stocks never
sold. Retry with `X-PAYMENT: <tx hash>`. The server finds the `Spent` event onchain and checks payee, amount and memo.
Each payment works once.

**Live agent.** Stock Port runs its own agent on this loop: it buys the brief with its stock-backed budget, decides
what the gap means for the loan, and publishes every receipt at `GET /api/agent/live` and on `/agent`.

## Known limits

- Loan Guard repays only from the reserve you fund. If the gap is bigger than your reserve can cover, the loan can still be liquidated.
- Loan Guard v2 can repay early on a weekend pool drift (30-minute pool TWAP at least 5% under the frozen NAV, counted
  up to 30%). A drift that closes before Monday means your reserve simply paid down debt early.
- Contracts price stocks per token against the Chainlink feed. Dividend reinvestment moves the B20 multiplier by
  under 0.1% (checked onchain Dec 4), well inside the slippage cap. Splits and issuer pauses are caught before they
  hit: the app reads the ownerless corporate-actions registry on Base ([`0xC455…6Fe2`](https://basescan.org/address/0xC455472cd39029F8309F0D762Ee587D65A596Fe2))
  and refuses buys, Loops and new deposits on a stock whose transfers are paused or whose multiplier changes within a
  day. `/markets` shows each stock's status. The deployed contracts don't read it themselves (they predate it).
- A starter crew vault is controlled by the creator's wallet until it moves to a Safe, so the vault caps debt at 1,000 USDC and keeps health at 2.0 or more until then.
- Loan Guard v2: when one repay uses the whole reserve, nothing is left for the keeper bounty, so that call pays the keeper $0. The repay itself still goes through.
- The keeper runs every 5 minutes from one server. `protect()` is open to anyone, so another keeper can step in, but we run only one.
- Stock pools on Aerodrome Slipstream V3 hold $5k to $600k of USDC each (scan Dec 5). Large buys move the price, so the app caps slippage and sizes small.
- Only stocks with a Coinbase Chainlink NAV feed are traded (that feed sets the minimum out). HOODc and the iShares ETFs have none yet, so they're left out. NFLXc, ORCLc, PLTRc, AMDc and NOWc use the feeds Aave prices them with.
- Dust Sweep needs `ZEROX_API_KEY`. Wallets without EIP-5792 batching confirm each approval and sell one by one, so a sweep is capped at 10 tokens.
- Stocks bought through the Basket Vault sit in the vault contract under your address, not in your wallet. They show in your portfolio and you can withdraw them any time, but you can't borrow against them on Aave until you withdraw.
- The Basket Vault records each user's stocks in token units. If a stock's own balance changes while it sits in the vault (a split or a B20 multiplier change), that change isn't shared out to vault holders. Withdraw to your wallet before a corporate action if you want it to land on you directly.
- The NYSE holiday list in the contracts runs to the end of 2027.
- The contracts have had internal reviews, not a third-party audit. Every risk we know of, and what stops it: [docs/security-model.md](docs/security-model.md).

## Run

```bash
cp .env.example .env.local
npm install
npm run dev
```

Deploy, env vars and cron jobs: `docs/LAUNCH.md`.
