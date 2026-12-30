/**
 * /docs: how Stock Port works, what it costs, what can go wrong, and every contract it touches.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import GateHead from "@/components/GateHead";
import DocsSearch from "@/components/DocsSearch";
import InsightSources from "@/components/InsightSources";
import { BASKET_VAULT } from "@/lib/basketVault";
import { BASKET_SELL } from "@/lib/basketSell";
import { AAVE_SPOKE, MIN_HEALTH, STOCK_RESERVES, WEEKEND_MIN_HEALTH } from "@/lib/aave";
import { UNIVERSE } from "@/lib/baskets";
import { NAV_DRIFT_MAX_PCT } from "@/lib/peg";
import { LOAN_GUARD } from "@/lib/loanGuard";
import { AUTOPILOT } from "@/lib/autopilotContract";
import { MAX_LEVERAGE, PERPS_FEE_PCT, SLIPPAGE_PCT } from "@/lib/perps";
import { OLD_WEEKEND_STOP, WEEKEND_STOP } from "@/lib/weekendStop";
import { LOOP_RESERVES, LOOP_STEPS, STOCK_LOOP } from "@/lib/stockLoop";
import { TOOL_GROUPS } from "@/lib/agentTools";
import { SITE_URL } from "@/lib/briefInfo";
import { SPEND_AGENT } from "@/lib/spendAgent";
import { CREWS } from "@/lib/crews";
import { VAULT_FACTORY } from "@/lib/crewVault";
import { basescanAddress } from "@/lib/txGuard";
import { getMetadata, listTokenizedStocks } from "@/lib/tokenizedStocks";

export const metadata = {
  title: "Docs · Stock Port",
  description: "How Stock Port works: borrowing USDC against tokenized stocks on Aave V4, Loan Guard, the weekend gap, fees, risks and contracts.",
};

const SECTIONS = [
  ["what", "What Stock Port is"],
  ["borrow", "How borrowing works"],
  ["guard", "Loan Guard"],
  ["portfolio", "Portfolio"],
  ["weekend", "The weekend gap"],
  ["weekend-stop", "Weekend Stop"],
  ["earn", "Earn (lend USDC)"],
  ["buy", "Buy and borrow"],
  ["perps", "Stock perps"],
  ["loop", "Loop (long with borrowed USDC)"],
  ["baskets", "Baskets"],
  ["communities", "Communities"],
  ["insights", "Market insights"],
  ["agent", "Spend Agent"],
  ["mcp", "AI agent commands"],
  ["x", "Borrow from X"],
  ["fees", "Fees"],
  ["risks", "Risks"],
  ["contracts", "Contracts"],
  ["stocks", "Stock contracts"],
  ["faq", "FAQ"],
] as const;

function Sec({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} data-doc className="doc-sec" style={{ scrollMarginTop: "var(--nav-h)" }}>
      <h2 className="disp" style={{ fontSize: 24, margin: 0 }}>
        {title}
      </h2>
      <div className="docs-body" style={{ marginTop: 10, fontSize: 15, lineHeight: 1.65, color: "var(--g80, #32353d)" }}>
        {children}
      </div>
    </section>
  );
}

const Addr = ({ a, label }: { a: string; label: string }) => (
  <li>
    {label}:{" "}
    <a href={basescanAddress(a as `0x${string}`)} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: "break-all" }}>
      {a}
    </a>
  </li>
);

/** Each stock's name and Coinbase prospectus. A failed lookup only hides that piece. */
async function stockRows() {
  const [tokens, meta] = await Promise.all([
    listTokenizedStocks().catch(() => []),
    Promise.all(UNIVERSE.map((s) => getMetadata(s).catch(() => undefined))),
  ]);
  // Every stock the site trades, not only the ones Aave lends against.
  return UNIVERSE.flatMap((symbol) => {
    const m = meta.find((x) => x?.symbol === symbol);
    const t = tokens.find((x) => x.symbol === symbol);
    const token = STOCK_RESERVES.find((r) => r.symbol === symbol)?.token ?? t?.contract_address ?? m?.contract_address;
    const p = m?.prospectus_url;
    return token ? [{ symbol, token, name: t?.name, prospectus: p?.startsWith("https://") ? p : undefined }] : [];
  });
}

export const revalidate = 3600;

export default async function DocsPage() {
  const stocks = await stockRows();
  const drop = ((1 - 1 / MIN_HEALTH) * 100).toFixed(0);
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ paddingBottom: 64 }}>
        <GateHead
          page
          gate="DOC"
          label="Docs"
          title={
            <>
              How Stock Port works.
            </>
          }
          sub="Where your stocks and USDC go, what it costs, what can go wrong."
        />

        <div className="docs-layout">
        <nav aria-label="On this page" className="docs-nav">
          <div className="eyebrow">On this page</div>
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>
        <div className="docs-main">
        <DocsSearch />

        <div>
          <Sec id="what" title="What Stock Port is">
            <p>
              Stock Port is your port of entry to tokenized stocks on Base: one place to do everything with them. Buy your first stock or a
              themed basket from $1. Earn on what you hold by lending it on Aave. Borrow USDC against it without selling, with Loan Guard watching the
              loan. Give an AI agent a budget backed by your stocks, or build a stock treasury with your community. More gates open as we build.
            </p>
            <p>
              It is non-custodial. Your stocks go into Aave&apos;s contract, never to a Stock Port wallet. Every transaction is built in your browser,
              shown to you, and signed by your own wallet.
            </p>
          </Sec>

          <Sec id="borrow" title="How borrowing works">
            <ol>
              <li>
                Pick a stock you hold and how much to deposit. Each stock has a collateral factor set by Aave, from 40% to 65%: the loan-to-value at
                which liquidation starts.
              </li>
              <li>Pick how much USDC to borrow. We show your health factor after the loan and the price at which you would be liquidated.</li>
              <li>
                Confirm. Wallets that support batching do the deposit, collateral switch and borrow in one confirm; others ask you to sign each step.
                Approvals are never unlimited.
              </li>
            </ol>
            <p>
              <b>Health factor</b> is your collateral (weighted by LTV) divided by what you owe. Below 1.00, anyone can liquidate part of your position. Stock
              Port refuses new loans that would leave health under {MIN_HEALTH} ({WEEKEND_MIN_HEALTH} while the US market is closed, since the reference price is frozen and can gap at the open), so a new loan can survive about a {drop}% fall before liquidation. With Buy and borrow, each buy must land within slippage plus {NAV_DRIFT_MAX_PCT}% of the reference price, and the new stock counts at the lower of its reference value and the USDC you paid.
            </p>
            <p>You can repay any time, in part or in full, and withdraw your stock when the loan is closed.</p>
          </Sec>

          <Sec id="guard" title="Loan Guard">
            <p>
              Loan Guard is a contract on Base. You park a USDC reserve in it and pick a trigger health, for example 1.25. If your health falls below the
              trigger, anyone can call it (our keeper, a Bankr agent or you), and it repays just enough of your Aave debt from <i>your own</i> reserve to
              bring health back to your target.
            </p>
            <p>
              It can only do three things with your money: repay your own Aave debt, pay a small bounty to whoever saved your loan, or send your
              reserve back to you. It never touches your stock, has no owner, no admin key and no upgrade path. You can withdraw whatever the guard
              hasn&apos;t used yet.
            </p>
            <p>
              <b>Keeper bounty.</b> Whoever calls the guard for you earns 0.5% of the amount it repays, capped at $0.50, paid from your reserve. That
              turns every bot on Base into a possible rescuer, so the save doesn&apos;t depend on one keeper winning the race at the Monday open. When you
              call it yourself, there is no bounty.
            </p>
            <p>
              Setup includes a one-time approval on Aave that lets Aave&apos;s Giver (a position manager that can only add funds) repay on your behalf.
              Without it, or with an empty reserve, the guard can&apos;t act, and the site shows it as not armed.
            </p>
          </Sec>

          <Sec id="portfolio" title="Portfolio">
            <p>
              <b>Positions</b> shows what your wallet holds on Base, your Aave loans, and what you have in Earn, Loan Guard, Weekend Stop and
              AutoPilot. Stocks are valued at the reference price (NAV), so a sale can bring a little more or less.
            </p>
            <p>
              <b>Activity</b> lists your Stock Port transactions, each with a link to Basescan. <b>Send</b> moves USDC to another address on
              Base. A transfer can&apos;t be undone, so check the address first.
            </p>
          </Sec>

          <Sec id="weekend" title="The weekend gap">
            <p>
              Tokenized stocks trade onchain all week, but the reference price Aave uses (Chainlink NAV) stops updating when US markets close for the
              weekend. On Monday it can jump in one step. A loan that looked safe on Friday can be liquidatable at the open, with no warning in between.
            </p>
            <p>
              Loan Guard has a separate, higher <b>weekend trigger</b> that applies from Friday 20:00 UTC to Monday 01:00 UTC and on US market holidays,
              so it can top up before the open instead of after. The weekend clock on the site shows which window you are in.
            </p>
            <p>
              <b>Weekend drift trigger.</b> The NAV is frozen, but the stocks keep trading onchain. When you switch Loan Guard on, it also watches the
              pools of the stocks you borrow against (up to four). If, during the weekend window, a pool&apos;s 30-minute average price sits 5% or more
              under the frozen NAV, the guard treats your loan as if NAV had already fallen by that gap and repays up to the health that survives it,
              before Monday&apos;s print. It uses a 30-minute average, not the spot price, so one large swap can&apos;t fake a gap, and it counts any gap
              above 30% as 30%. Pools without enough price history are skipped.
            </p>
          </Sec>

          <Sec id="weekend-stop" title="Weekend Stop">
            <p>
              Weekend Stop protects a loan without a USDC reserve. It is a contract on Base that, while US markets are closed, can sell a small
              part of your stock collateral and use the USDC to repay your Aave debt, so the Monday NAV print can&apos;t liquidate you.
            </p>
            <p>
              <b>When it fires.</b> Only from Friday 20:00 UTC to Monday 01:00 UTC and on NYSE holidays, and only when your health, priced at the
              stock&apos;s 30-minute Aerodrome pool average instead of the frozen Chainlink NAV, falls under the floor you picked (1.3 to 1.6). If you
              also run Loan Guard with USDC left, Loan Guard goes first.
            </p>
            <p>
              <b>How much it sells.</b> Just enough to bring that projected health back to your target. The first step sells half of that, then it
              waits 30 minutes before the next one, and no single step sells more than 2% of the pool. Each sale must fill within your slippage
              (2% by default) of the 30-minute average, the call must lower your debt and must not lower your health, or it reverts. Any USDC left
              after the repay goes back to your wallet.
            </p>
            <p>
              <b>What you approve.</b> Once: Aave&apos;s Taker (withdraws) and Giver (repays) as position managers, plus a withdraw allowance for one
              stock that you can set back to zero any time with Turn off. The contract has no owner, no admin key and no upgrade path. Anyone can call
              it and earn 0.5% of the repay, capped at $0.50.
            </p>
            <p>
              <b>Trade-off.</b> If Monday opens higher than the weekend pool price, you sold below it. That costs less than the liquidation penalty it
              prevents.
            </p>
          </Sec>

          <Sec id="earn" title="Earn (lend USDC)">
            <p>
              Earn deposits your USDC into the Aave V4 pool on Base that stock borrowers borrow from. You earn the interest they pay, plus any
              live Merkl rewards on USDC supply. The base rate is variable and moves with how much of the pool is borrowed; the rewards run for a
              set period and are claimed separately on Merkl.
            </p>
            <p>
              You can withdraw any time the pool has free USDC. When nearly all of it is borrowed, a withdrawal waits until borrowers repay or new
              lenders join; the rate rises sharply at that point, which pulls USDC back in. Your USDC deposit isn&apos;t used as collateral, so
              it never affects any loan you have. Stock Port takes no fee on Earn.
            </p>
            <p>
              Earn on stocks you hold is a different deposit. On the Borrow page, deposit the stock and leave Borrow USDC at 0. The stock keeps
              following its price, and any Aave reward on that stock (shown as Earn now on each basket) is paid on top. With no loan there is
              no liquidation risk, and you can withdraw it any time.
            </p>
          </Sec>

          <Sec id="buy" title="Buy and borrow">
            <p>
              Don&apos;t hold a tokenized stock yet? Spend USDC and Stock Port buys the stock (or the Big 7 basket) on Aerodrome, deposits
              it on Aave and borrows against it. Each buy is checked against the Chainlink price with at most 1% slippage, and we deposit only the
              amount the swap guarantees. Anything extra stays in your wallet.
            </p>
          </Sec>

          <Sec id="perps" title="Stock perps">
            <p>
              Perpetual futures (perps) let you go long or short on a stock with leverage. You don&apos;t own the stock or its token, and there is no
              expiry. Go long if you expect the price to rise, short if you expect it to fall. Orders are filled by Veranta (called Avantis until
              September 2026), a perps exchange on Base, which holds your margin while a position is open. Prices are per share, so they can differ
              from a token that stands for more than one share (SNDKc stands for 8).
            </p>
            <p>
              <b>Enable Trading.</b> The first time, your wallet asks for up to three confirmations: a USDC limit for this order&apos;s margin, a
              limit of $1 for fees, and a trading key kept in this browser. On most wallets they are free signatures. After that you only confirm again
              when an order needs a higher limit. Closing doesn&apos;t need a limit. The key can&apos;t withdraw or move your USDC, it expires after 30 days,
              and you can disable it at any time.
            </p>
            <p>
              <b>Order types.</b> A market order fills now, at most {SLIPPAGE_PCT}% from the mark price. A limit order waits for your price and holds its margin
              until it fills or you cancel it. Take profit and stop loss close the position for you when the price gets there. A fast move can fill past
              your price.
            </p>
            <p>
              <b>Margin and leverage.</b> Order value is margin times leverage. $50 of margin at 4x is a $200 position: a 10% move is a gain or loss of about
              $20. Margin is isolated, so one position can&apos;t touch the rest of your USDC. The smallest order is $10 or $100, depending on the stock, and leverage goes up to {MAX_LEVERAGE}x.
            </p>
            <p>
              <b>Liquidation.</b> A position is liquidated when it has lost about 85% of its margin. At 4x that is a move of roughly 21% against you.
            </p>
            <p>
              <b>Fees and funding.</b> Stock Port charges {PERPS_FEE_PCT}% of the order value on market orders, when you open and when you close. Limit orders have
              no Stock Port fee. Veranta adds a spread. Funding is paid between longs and shorts every hour.
            </p>
            <p>
              <b>Sharing.</b> You can share a card for an open position or a closed trade. A closed trade&apos;s card is built from the trade on Base, not
              from numbers in the link. It shows PNL after Veranta&apos;s costs and before the Stock Port fee. The dollar amount is hidden unless you turn it on.
            </p>
            <p>
              <b>Trading hours.</b> Large stocks trade from Sunday 8 PM to Friday 8 PM New York time, others from 9:30 AM to 4 PM on trading days. You
              can&apos;t open or close while a market is closed, and its price can jump past your liquidation price when it reopens.
            </p>
          </Sec>

          <Sec id="loop" title="Loop (long with borrowed USDC)">
            <p>
              Loop gives you more exposure to one stock than the USDC you put in. It is the same looping that lending apps on other chains call
              Multiply or one-click leverage, built on Aave V4 and Aerodrome. It is one transaction through the StockLoop contract, in any wallet: wallets that bundle calls
              confirm once; other wallets sign two gasless permits (an exact borrow allowance and an exact USDC approval, plus one-time setup
              signatures on your first Loop), then confirm one transaction. StockLoop has no owner, holds nothing between transactions, and can
              only act for the wallet that sends the transaction.
            </p>
            <p>
              <b>Opening, step by step</b> (example: $10 at 1.5x on NVDAc):
            </p>
            <ol>
              <li>The 0.3% Stock Port fee is taken from your USDC ($0.045 on a $15 position).</li>
              <li>The rest of your USDC buys NVDAc on Aerodrome, and the NVDAc is deposited on Aave as collateral.</li>
              <li>
                You borrow USDC against it. Aave checks your loan on every borrow, so this happens in small rounds: borrow, buy more NVDAc, deposit
                it, borrow again, until you owe $5.
              </li>
            </ol>
            <p>You end with about $15 of NVDAc on Aave and about $5 of debt. Every buy is checked against the Chainlink price, max 1% slippage.</p>
            <p>
              <b>What to expect.</b> Leverage works both ways. At 1.5x, if NVDAc rises 10% your $10 becomes about $11.50. If it falls 10%, it becomes about
              $8.50. Your debt grows with Aave&apos;s variable USDC borrow rate, so the position slowly costs money while it is open. There is no
              funding rate and no expiry. Loop is long only: Aave doesn&apos;t lend tokenized stocks, so you can&apos;t short with it.
            </p>
            <p>
              <b>Liquidation.</b> Health is the stock you have on Aave, valued at the Max LTV, divided by what you owe. Under 1, Aave liquidators can
              sell part of your stock to repay the loan and keep a bonus. At 1.5x on a stock with a 65% Max LTV, health starts near 1.94, so a drop of
              roughly 48% can trigger it. The screen shows the exact drop for your stock before you confirm. A Loop is refused onchain if health would start
              under {MIN_HEALTH} ({WEEKEND_MIN_HEALTH} while US markets are closed), if the stock had a split or trading halt in the last day, or
              if its price feed is stale. Loan Guard repays from its reserve when health falls toward its trigger.
            </p>
            <p>
              <b>Closing.</b> Press Close position. In one transaction (after one signature for the exact withdraw allowance) it withdraws some stock, sells it for USDC, repays the loan, and repeats until
              the loan is paid off. The rest of your stock comes back to your wallet. You don&apos;t need USDC to close. You can also repay with your
              own USDC and withdraw everything.
            </p>
            <p>
              <b>Stocks:</b> {LOOP_RESERVES.map((r) => r.symbol).join(", ")}. Weekend Stop covers the same ones.
            </p>
            <p>
              <b>Sizes:</b> {LOOP_STEPS.map((l) => `${l / 10_000}x`).join(", ")}. A stock with a lower Max LTV shows fewer of them, and fewer show while US
              markets are closed.
            </p>
            <p>
              <b>Costs:</b> 0.3% of the position when you open, Aave borrow interest while it is open, Aerodrome pool fees and price impact on every
              buy and sell, and gas.
            </p>
          </Sec>

          <Sec id="baskets" title="Baskets">
            <p>
              A basket is a themed set of tokenized stocks, like Big 7 or IPO Szn, with fixed weights. Buying one swaps your USDC into every stock in
              one transaction, from $1. Each swap must fill within the max slippage of the stock&apos;s Chainlink reference price, or it cancels.
            </p>
            <p>
              Rotate sells one basket and buys another in one go. AutoPilot can rotate for you under rules you set onchain: how often, how much
              slippage, and when to cut a loser. The stocks stay yours, in your wallet or in Aave under your address.
            </p>
            {BASKET_VAULT && (
              <p>
                <b>Basket vault.</b> Wallets that can&apos;t bundle transactions (Rabby, MetaMask without smart accounts) would need one approval per
                stock to sell a basket. So for those wallets, a basket you buy goes into the basket vault under your address instead. Selling or
                rotating it is then one transaction, with no approvals. The vault has no owner: only you can sell or withdraw what it holds for you,
                and <b>Withdraw all to my wallet</b> on the Portfolio page sends it back in one transaction. Aave can only lend against stocks in your wallet,
                so withdraw first if you want to borrow against them. Coinbase Wallet and Base Account already bundle, so their baskets go straight
                to the wallet.
              </p>
            )}
          </Sec>

          <Sec id="communities" title="Communities">
            <p>
              A community is a coin community with a shared stock vault. The community creator opens it in one tx, no multisig needed. Set the vault address
              as your coin&apos;s fee or reward recipient on Clanker, Bankr or Zora. USDC and WETH fees land there, and anyone can pull Clanker fees
              into it with one tap.
            </p>
            <p>
              Anyone can press Invest. The fees first pay down the community&apos;s loan, then buy the community&apos;s basket and deposit it on Aave, where
              it earns. Nobody else, including Stock Port, can move the vault.
            </p>
            <p>
              <b>Starter vault.</b> It opens controlled by the creator&apos;s wallet, with tighter limits: the loan can&apos;t pass $1,000 and health
              must stay at 2.00 or more (2.50 while US markets are closed).
            </p>
            <p>
              <b>Safe vault.</b> The creator can hand control to the community&apos;s Safe multisig, once and for good. Then the cap is lifted and the
              floor is 1.60 (2.00 while closed). To borrow, open the community page, fill in the amount and the address, copy the call, paste it into
              the Safe Transaction Builder, and collect the signatures.
            </p>
          </Sec>

          <Sec id="insights" title="Market insights">
            <p>
              Insights explain what is moving tokenized stocks. An AI model writes them from the evidence below. A second check must
              then prove every line with a quote from a source, and a line it can&apos;t prove isn&apos;t shown. A third check asks whether the card makes sense next to the last sessions and the calendar ahead. They can still be wrong, and they are not financial advice.
            </p>
            <ul>
              <li>News: articles found through web search, linked below.</li>
              <li>Company filings from the SEC, also for any change of CEO, and rate statements from the Federal Reserve.</li>
              <li>Official release dates of US reports from the BEA, the BLS and the Fed. A card goes when its event has passed.</li>
              <li>Prices: Coinbase&apos;s tokenized stock data and Chainlink closing prices.</li>
              <li>Net flows and whale trades ($100K+): swaps in each stock&apos;s main pool on Base over 24 hours.</li>
            </ul>
            <p>
              Each stock page also shows a bull case and a bear case: what could go right for the company and what could go wrong. Both sides
              have the same number of points, and every point rests on a news article, a filing or the company&apos;s reported results. Points on
              results are taken straight from the SEC filing, compared with a year before. They are written about once a trading day. There is no score and no price target, and the choice is yours.
            </p>
            <InsightSources />
          </Sec>

          <Sec id="agent" title="Spend Agent">
            <p>
              Spend Agent lets an agent you choose pay approved addresses by borrowing USDC against your stocks, inside limits you set: per payment,
              per day, and a health floor. It can&apos;t move your stocks, withdraw collateral, or pay anyone you didn&apos;t approve. Switch it off
              any time.
            </p>
            <p>
              <b>Paid APIs.</b> Stock Port&apos;s gap brief (<code>/api/brief</code>) takes standard x402 (a signed USDC authorization, any x402
              client) or a Spend Agent payment (USDC borrowed against your stocks).
            </p>
          </Sec>

          <Sec id="mcp" title="AI agent commands">
            <p>
              Any AI agent can use Stock Port through a public MCP server at <code>{SITE_URL}/api/mcp</code>. Setup is on the{" "}
              <Link href="/agents">AI Agents page</Link>.
            </p>
            {TOOL_GROUPS.map((g) => (
              <div key={g.title}>
                <h3 style={{ fontSize: 16, margin: "18px 0 0" }}>{g.title}</h3>
                <p className="muted" style={{ margin: "2px 0 6px" }}>{g.note}</p>
                <ul>
                  {g.tools.map(([name, does]) => (
                    <li key={name}>
                      <code>{name}</code>: {does}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Sec>

          <Sec id="x" title="Borrow from X">
            <p>
              With a Bankr account you can post &ldquo;@bankrbot borrow 10 USDC against my NVDAc on Stock Port&rdquo;. Stock Port builds the exact
              transactions and Bankr signs them from your own Bankr wallet, under the same rules: no unlimited approvals and no new loan under health{" "}
              {MIN_HEALTH}. Setup is on the <Link href="/agents#x">AI Agents page</Link>.
            </p>
          </Sec>

          <Sec id="fees" title="Fees">
            <ul>
              <li>
                <b>Stock Port fee:</b> none on borrowing, baskets and swaps. Loop charges 0.3% of the position size when you open it.
              </li>
              <li>
                <b>Stock perps:</b> 0.05% of the position size to Stock Port when a market order opens or closes. Opening with a limit order has no Stock
                Port fee. Veranta&apos;s spread is part of your price, and funding is paid or received while the position is open.
              </li>
              <li>
                <b>Interest:</b> Aave&apos;s variable USDC borrow rate, paid to Aave lenders. It changes with demand. The base rate is on the{" "}
                <Link href="/markets">Markets page</Link>. Aave V4 can add a risk premium per position, so your rate can be higher than the base.
              </li>
              <li>
                <b>Swaps (Buy and borrow, Loop, Close position):</b> the Aerodrome pool fee and any price impact, capped by the 1% slippage limit.
              </li>
              <li>
                <b>Bridge:</b> LI.FI takes 0.25%, plus what the bridge itself charges. From Solana you can bridge SOL and USDC to Base. The full cost is shown before you confirm. Stock Port adds
                nothing.
              </li>
              <li>
                <b>Liquidation:</b> if it happens, Aave gives liquidators a bonus paid from your collateral.
              </li>
              <li>
                <b>Gas:</b> Base network fees, usually a few cents.
              </li>
            </ul>
          </Sec>

          <Sec id="risks" title="Risks">
            <p>
              <b>Not financial advice.</b> Market insights, basket returns, Aave rates and AutoPilot rules show what already happened or what you
              set. They don&apos;t predict prices. Past results don&apos;t predict future ones.
            </p>
            <ul>
              <li>
                <b>Liquidation.</b> If the stock falls far enough, part of your collateral is sold to repay the loan, plus a fee. You keep the USDC you
                borrowed.
              </li>
              <li>
                <b>Leverage.</b> A Loop gains and loses more than the stock does (about 1.5x at 1.5x), and the borrow rate adds a cost every day it is open.
                Liquidation comes sooner than on a plain loan.
              </li>
              <li>
                <b>Weekend and holiday gaps.</b> Prices can jump at the open with nothing in between. Loan Guard reduces this risk only if it is armed and
                has enough reserve.
              </li>
              <li>
                <b>Price gaps.</b> The pool price of a tokenized stock can drift away from the real share price, especially when markets are closed or
                pools are thin. Buys are paused when the gap is over 2% and a fresh reference price is available. When the reference is stale, as on
                weekends, that check can&apos;t run.
              </li>
              <li>
                <b>Smart contracts.</b> Aave V4, Aerodrome, the token contracts, Loan Guard and AutoPilot can all have bugs. Loan Guard and AutoPilot are
                new and have not had an external audit.
              </li>
              <li>
                <b>Keepers can be late.</b> Loan Guard needs someone to call it. Anyone can, and the bounty pays them to, but no keeper is guaranteed
                to be on time. A weekend drift repay can also fire on a gap that closes before Monday; your reserve then simply paid down debt early.
              </li>
              <li>
                <b>No shareholder rights.</b> Tokenized stocks track a reference price. They give no voting rights or ownership in the company.
              </li>
              <li>
                <b>Where you live.</b> Not available in the US, UK or other restricted regions.
              </li>
            </ul>
            <p>Nothing here is investment advice.</p>
          </Sec>

          <Sec id="contracts" title="Contracts on Base">
            <ul>
              <Addr label="Aave V4 Spoke (Coinbase Stocks)" a={AAVE_SPOKE} />
              {LOAN_GUARD && <Addr label="Loan Guard" a={LOAN_GUARD} />}
              {WEEKEND_STOP && <Addr label="Weekend Stop" a={WEEKEND_STOP} />}
              {OLD_WEEKEND_STOP && <Addr label="Weekend Stop (first version)" a={OLD_WEEKEND_STOP} />}
              {STOCK_LOOP && <Addr label="StockLoop (Loop and Close)" a={STOCK_LOOP} />}
              {SPEND_AGENT && <Addr label="Spend Agent" a={SPEND_AGENT} />}
              {CREWS && <Addr label="Communities" a={CREWS} />}
              {VAULT_FACTORY && <Addr label="Community vault factory" a={VAULT_FACTORY} />}
              {AUTOPILOT && <Addr label="AutoPilot" a={AUTOPILOT} />}
              {BASKET_VAULT && <Addr label="Basket vault" a={BASKET_VAULT} />}
              {BASKET_SELL && <Addr label="Basket sell (Permit2 one-signature sells)" a={BASKET_SELL} />}
            </ul>
            <p>
              Every Stock Port transaction carries our Builder Code, so you can check our real usage on the <Link href="/stats">Stats page</Link>.
            </p>
          </Sec>

          <Sec id="stocks" title="Stock contracts">
            <p>Every stock you can buy or borrow against on Stock Port, with its Base address and Coinbase prospectus. Match the address before you buy.</p>
            <ul>
              {stocks.map((s) => (
                <li key={s.symbol}>
                  <strong>{s.symbol}</strong>
                  {s.name ? ` · ${s.name}` : ""}:{" "}
                  <a href={basescanAddress(s.token as `0x${string}`)} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: "break-all" }}>
                    {s.token}
                  </a>
                  {s.prospectus && (
                    <>
                      {" · "}
                      <a href={s.prospectus} target="_blank" rel="noreferrer">
                        Prospectus
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Sec>

          <Sec id="faq" title="FAQ">
            <p>
              <b>Can Stock Port take my stocks?</b> No. For loans they sit in Aave&apos;s contract under your address. If you use AutoPilot, the
              stocks you put in it sit in the AutoPilot contract, where only your chosen agent can trade them inside your rules, and exit() returns
              everything to you. If you bought a basket into the basket vault, it sits there under your address, and only you can sell it or
              withdraw it. No Stock Port wallet ever holds them.
            </p>
            <p>
              <b>Do I need to repay by a date?</b> No. There is no due date. Interest keeps adding up until you repay.
            </p>
            <p>
              <b>Which wallets work?</b> Base Account, MetaMask, Coinbase Wallet, Rabby, Phantom and others. On a phone, open the site inside your wallet
              app.
            </p>
            <p>
              <b>Where do I see my loan?</b> On the <Link href="/dashboard">Portfolio page</Link>, after connecting your wallet.
            </p>
          </Sec>
        </div>
        </div>
        </div>
      </section>
    </main>
  );
}
