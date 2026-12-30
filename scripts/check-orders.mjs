// Checks how the chat reads orders: whole sentences only, no guessed amounts, and the gate behind the AI. No network.
// Someone's sentence was read wrong? Add it here first. Run: npm run check-orders
import { asksMore, doubt, readOrder } from "../lib/orderText.ts";
let bad = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: got ${got}, want ${want}`}`);
};
const short = (o) => {
  if (!o) return "not read";
  if (o.kind === "swap") return `swap ${o.amount} ${o.from}${o.to ? ` to ${o.to}` : ""}`;
  const size = o.kind === "buy" ? (o.usd === undefined ? "?" : `$${o.usd}`) : !o.size ? "?" : "usd" in o.size ? `$${o.size.usd}` : `${o.size.pctBps / 100}%`;
  return `${o.kind} ${size} ${o.target.name}`;
};
for (const [text, want] of [
  // Read wrong on the live site on Dec 30, 2026.
  ["Sell $20 of my Big 7", "sell $20 Big 7"],
  ["Sell $5 of NVDA", "sell $5 NVDA"],
  ["sell 2 NVDA", "sell ? NVDA"],
  ["sell some of my TSLA", "sell ? TSLA"],
  ["sell a quarter of my Big 7", "sell 25% Big 7"],
  ["sell none of my NVDA", "not read"],
  ["Buy $1,000 of Big 7", "buy $1000 Big 7"],
  ["Buy $1,500 of AI Bubble", "buy $1500 AI Bubble"],
  ["buy $20 of Big 7 tomorrow if it drops 5%", "not read"],
  ["buy $5 of Big 7 and then borrow against it", "not read"],
  ["swap 5 usdc to btc", "swap 5 USDC to BTC"],
  ["swap 1,000 usdc to eth", "swap 1000 USDC to ETH"],
  // What the app itself suggests must be read without the AI.
  ["Get started with $5 of Big 7", "buy $5 Big 7"],
  ["Buy $10 of Port Elon", "buy $10 Port Elon"],
  ["Buy $5 of IPO Szn", "buy $5 IPO Szn"],
  ["Sell 50% of my Big 7", "sell 50% Big 7"],
  ["Sell all NVDA", "sell 100% NVDA"],
  ["Sell half of my TSLAc", "sell 50% TSLA"],
  ["Swap 5 USDC to ETH for gas", "swap 5 USDC to ETH"],
  // Other ways to say it.
  ["please buy $5 of nvidia", "buy $5 NVDA"],
  ["buy 20 dollars of mag 7", "buy $20 Big 7"],
  ["buy big 7 for $20", "buy $20 Big 7"],
  ["buy $1.5k of cloud port", "buy $1500 Cloud Port"],
  ["buy Big 7", "buy ? Big 7"],
  ["invest $50 in crypto port now", "buy $50 Crypto Port"],
  ["sell my Big 7", "sell ? Big 7"],
  ["sell nvidia", "sell ? NVDA"],
  ["Sell my Apple stock", "sell ? AAPL"],
  ["sell half my NVDA", "sell 50% NVDA"],
  ["sell 12.5% of Tesla", "sell 12.5% TSLA"],
  ["sell all of my Big 7 basket.", "sell 100% Big 7"],
  ["sell all NOW", "sell 100% NOW"],
  ["buy $5 of ServiceNow", "buy $5 NOW"],
  // Anything not fully understood is not an order.
  ["sell all now", "not read"],
  ["sell now", "not read"],
  ["don't sell my NVDA", "not read"],
  ["sell all but 10% of my NVDA", "not read"],
  ["sell all my NVDA if it hits $200", "not read"],
  ["buy $20 of Big 7 at $300", "not read"],
  ["buy $20 of Big 7 every week", "not read"],
  ["sell NVDA and TSLA", "not read"],
  ["buy $20 of NVDA and $30 of TSLA", "not read"],
  ["buy $20 of dogecoin", "not read"],
  ["should I buy Big 7?", "not read"],
  ["get me a coffee", "not read"],
  ["", "not read"],
]) check(`"${text}"`, short(readOrder(text)), want);
check('"Buy $1,5 of Big 7" with a decimal comma', short(readOrder("Buy $1,5 of Big 7", true)), "buy $1.5 Big 7");

const buy = (usd, basketId = "big7") => ({ kind: "buy", basketId, usd });
const sell = (size, symbol = "NVDAc") => ({ kind: "sell", symbol, ...size });
const all = { pctBps: 10_000 };
for (const [said, action, passes] of [
  [["could you grab me $20 worth of the Big 7 basket"], buy(20), true],
  [["I'd love to buy Big 7"], buy(7), false],
  [["I'd love to buy Big 7"], buy(20), false],
  [["buy $5 of nvidia"], buy(5), false],
  [["buy $20 of Big 7 tomorrow if it drops 5%"], buy(20), false],
  [["buy $20 of Big 7 when the market opens"], buy(20), false],
  [["buy $1,000 of Big 7 basket for me ok"], buy(1), false],
  [["get rid of my nvidia"], sell(all), false],
  [["get rid of all my nvidia"], sell(all), true],
  [["sell 20 of my nvidia"], sell({ pctBps: 2_000 }), false],
  [["I want out of $20 in NVDA"], sell({ usd: 20 }), true],
  [["I want out of $20 in NVDA"], sell(all), false],
  [["I want out of 20% in NVDA"], sell({ usd: 20 }), false],
  [["sell all my TSLA"], sell(all), false],
  [["sell everything but 10% of NVDA"], sell(all), false],
  [["don't sell all my NVDA"], sell(all), false],
  // An answer to "How much of your NVDA?" counts. A new request never borrows an amount from an old one.
  [["sell my nvidia", "half"], sell({ pctBps: 5_000 }), true],
  [["sell my nvidia", "yes"], sell(all), false],
  [["buy the Big 7", "20"], buy(20), true],
  [["sell all my TSLA", "sell my NVDA"], sell(all), false],
  [["swap some eth", "0.01"], { kind: "swap", from: "ETH", amount: "0.01" }, true],
  [["swap some eth"], { kind: "swap", from: "ETH", amount: "0.01" }, false],
  // The site's other languages.
  [["vende la mitad de mi NVDA"], sell({ pctBps: 5_000 }), true],
  [["vender metade da minha Nvidia"], sell({ pctBps: 5_000 }), true],
  [["vends la moitié de mes NVDA"], sell({ pctBps: 5_000 }), true],
  [["NVDA'nın yarısını sat"], sell({ pctBps: 5_000 }), true],
  [["NVDA'nın tamamını sat"], sell(all), true],
  [["卖出一半 NVDA"], sell({ pctBps: 5_000 }), true],
  [["compra $20 de Big 7"], buy(20), true],
  [["compra $20 de Big 7 si baja"], buy(20), false],
  [["no vendas todo mi NVDA"], sell(all), false],
]) check(`gate: ${said.join(" / ")} → ${action.kind} ${action.usd ?? action.amount ?? `${action.pctBps / 100}%`}`, !doubt(action, said), passes);

for (const [text, want] of [["buy $5 of Big 7 and then borrow against it", true], ["sell half my NVDA and TSLA", true], ["buy $5 of Big 7", false]]) check(`more than one step: "${text}"`, asksMore(text), want);
process.exit(bad ? 1 : 0);
