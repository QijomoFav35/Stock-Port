/**
 * The success state for every transaction on Stock Port.
 * - With `kind`: a premium receipt card made for that action (colour, eyebrow, title, amount, stocks, one stock fact).
 * - Without `kind`: the small animated check, "Successful" and one line.
 * Headers carry no full stop. Copy stays neutral: no promises, no claims about who backs what.
 * Facts are moments from the stock's own market history, never about a person.
 */
import { findBasket } from "@/lib/baskets";
import { useTr } from "@/components/LangProvider";

export function SuccessCheck({ size = 26 }: { size?: number }) {
  return (
    <svg className="ok-check" width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
      <circle className="ok-check-c" cx="26" cy="26" r="24" />
      <path className="ok-check-t" d="M15 27l7 7 15-16" />
    </svg>
  );
}

export type ReceiptKind =
  | "buy" | "sell" | "rotate" | "swap" | "earn" | "borrow" | "send" | "sweep"
  | "perp" | "perpClose" | "perpLimit" | "guard" | "weekend" | "autopilot" | "agent" | "crew" | "withdraw" | "bridge";

const COPY: Record<ReceiptKind, { eyebrow: string; title: string; sub: string; theme: string }> = {
  buy: { eyebrow: "Based Chad", title: "You're in", sub: "Your position is live", theme: "big7" },
  sell: { eyebrow: "Top Chad move", title: "Cashed out", sub: "At least this much is in your wallet", theme: "sell" },
  rotate: { eyebrow: "Fresh lineup", title: "Rotation complete", sub: "Your bag has new names", theme: "rotate" },
  swap: { eyebrow: "Swap", title: "Swap complete", sub: "It's in your wallet", theme: "swap" },
  bridge: { eyebrow: "Bridge", title: "Landed on Base", sub: "It's in your wallet", theme: "swap" },
  earn: { eyebrow: "Earn", title: "USDC put to work", sub: "Interest adds up from today", theme: "earn" },
  borrow: { eyebrow: "Borrow", title: "USDC unlocked", sub: "Your stocks stay in place", theme: "borrow" },
  perp: { eyebrow: "Perps", title: "Position opened", sub: "Order filled", theme: "ai" },
  perpClose: { eyebrow: "Perps", title: "Position closed", sub: "Your USDC is back in your wallet", theme: "sell" },
  perpLimit: { eyebrow: "Perps", title: "Limit order placed", sub: "It fills at your price", theme: "ai" },
  send: { eyebrow: "Send", title: "Sent", sub: "On its way", theme: "swap" },
  sweep: { eyebrow: "Clean wallet", title: "Dust swept", sub: "Leftovers turned into stocks", theme: "earn" },
  guard: { eyebrow: "Loan Guard", title: "Loan Guard is on", sub: "It follows the rules you set", theme: "borrow" },
  weekend: { eyebrow: "Weekend stop", title: "Weekend stop is set", sub: "It follows the rules you set", theme: "borrow" },
  autopilot: { eyebrow: "Autopilot", title: "Autopilot is on", sub: "Your plan runs on schedule", theme: "rotate" },
  agent: { eyebrow: "Spend agent", title: "Agent is set", sub: "It stays inside your limits", theme: "rotate" },
  crew: { eyebrow: "Community", title: "Done", sub: "Confirmed on Base", theme: "big7" },
  withdraw: { eyebrow: "Vault", title: "Moved to your wallet", sub: "Your stocks are in your wallet now", theme: "swap" },
};

const BASKET_THEME: Record<string, { theme: string; sub: string }> = {
  big7: { theme: "big7", sub: "Seven names, one move" },
  "ai-bubble": { theme: "ai", sub: "You're early to the build-out" },
  "ipo-szn": { theme: "ipo", sub: "First in line" },
  "port-elon": { theme: "elon", sub: "Built for the frontier" },
  "crypto-bros": { theme: "crypto", sub: "Onchain and in it" },
  "chip-port": { theme: "ai", sub: "The silicon is yours" },
  "cloud-port": { theme: "ipo", sub: "Software in the bag" },
};

// Moments from each stock's market history: IPO prices and comebacks. Each checked against at least two sources
// (Dec 2026). Stock-only, no people.
const FACTS: Record<string, string[]> = {
  AAPL: ["Apple went public on December 12, 1980 at $22 a share.", "In 1997 Apple was near bankruptcy. Microsoft bought $150 million of its stock that year."],
  MSFT: ["Microsoft went public in 1986 at $21 a share."],
  GOOGL: ["Google went public in August 2004 at $85 a share, through a rare Dutch auction."],
  AMZN: ["Amazon went public in 1997 at $18 a share, as an online bookstore.", "Amazon fell about 94% after the dot-com crash. It passed its 1999 high again in 2009."],
  META: ["Facebook went public in May 2012 at $38 a share.", "Meta fell about 76% from 2021 to late 2022, then rose 194% in 2023."],
  NVDA: ["NVIDIA went public in January 1999 at $12 a share.", "NVIDIA rose 239% in 2023, the best in the S&P 500 that year."],
  TSLA: ["Tesla went public in June 2010 at $17 a share, the first US automaker to list in over 50 years."],
  CRCL: ["Circle priced its IPO at $31 in June 2025 and closed its first day up 168%."],
};

const tick = (s: string) => s.replace(/c$/, "");

export default function Success({
  line,
  center = false,
  kind,
  amount,
  basket,
  title,
  sub,
  chips,
}: {
  line?: string;
  center?: boolean;
  kind?: ReceiptKind;
  amount?: number;
  basket?: string;
  title?: string;
  sub?: string;
  chips?: string[];
}) {
  const tr = useTr();
  if (!kind) {
    return (
      <div className={`ok-box${center ? " ok-center" : ""}`} role="status">
        <div className="ok-head">
          <SuccessCheck />
          <span>{tr("Successful")}</span>
        </div>
        {line && <div className="ok-line">{tr(line)}</div>}
      </div>
    );
  }

  const c = COPY[kind];
  const b = basket ? findBasket(basket) : undefined;
  const bt = b ? BASKET_THEME[b.id] : undefined;
  const syms = chips ?? (b ? b.legs.map((l) => tick(l.symbol)) : []);
  const pool = syms.flatMap((s) => FACTS[s] ?? []);
  // Same fact for the same card on re-render; varies between baskets and amounts.
  const fact = (kind === "buy" || kind === "rotate") && pool.length ? pool[Math.floor((amount ?? 0) * 100) % pool.length] : undefined;
  const theme = kind === "buy" || kind === "rotate" ? bt?.theme ?? c.theme : c.theme;
  const heading = title ?? (kind === "buy" && b ? `Welcome to ${b.name}` : c.title);
  const date = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className={`rc rc-${theme}`} role="status">
      <div className="rc-top">
        <span>{tr("Stock Port")}</span>
        <span>{tr(c.eyebrow)}</span>
      </div>
      <div className="rc-ok">
        <SuccessCheck size={18} />
        <span>{tr("Successful")}</span>
      </div>
      <div className="rc-title">{tr(heading)}</div>
      <div className="rc-sub">{tr(sub) ?? (kind === "buy" && bt ? tr(bt.sub) : tr(c.sub))}</div>
      {amount !== undefined && <div className="rc-amt">${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>}
      {syms.length > 0 && (
        <div className="rc-chips">
          {syms.slice(0, 8).map((s) => (
            <span key={s}>{tr(s)}</span>
          ))}
        </div>
      )}
      {line && <div className="rc-line">{tr(line)}</div>}
      {fact && (
        <div className="rc-fact">
          <b>{tr("Did you know")}</b>
          {tr(fact)}
        </div>
      )}
      <div className="rc-foot">
        <span>{tr(date)}</span>
        <span>{tr("Base")}</span>
      </div>
    </div>
  );
}
