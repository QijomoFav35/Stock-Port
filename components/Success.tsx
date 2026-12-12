/**
 * The success state for every transaction on Stock Port.
 * - With `kind`: a premium receipt card made for that action (colour, eyebrow, title, amount, stocks, one stock fact).
 * - Without `kind`: the small animated check, "Successful" and one line.
 * Headers carry no full stop. Copy stays neutral: no promises, no claims about who backs what.
 * Facts are about the stock's company only (founding years), never about a person.
 */
import { findBasket } from "@/lib/baskets";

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
  | "guard" | "weekend" | "autopilot" | "agent" | "crew" | "withdraw";

const COPY: Record<ReceiptKind, { eyebrow: string; title: string; sub: string; theme: string }> = {
  buy: { eyebrow: "Based Chad", title: "You're in", sub: "Your position is live", theme: "big7" },
  sell: { eyebrow: "Top Chad move", title: "Cashed out", sub: "At least this much is in your wallet", theme: "sell" },
  rotate: { eyebrow: "Fresh lineup", title: "Rotation complete", sub: "Your bag has new names", theme: "rotate" },
  swap: { eyebrow: "Swap", title: "Swap complete", sub: "It's in your wallet", theme: "swap" },
  earn: { eyebrow: "Earn", title: "Your USDC is earning", sub: "Interest adds up from today", theme: "earn" },
  borrow: { eyebrow: "Borrow", title: "USDC unlocked", sub: "Your stocks stay in place", theme: "borrow" },
  send: { eyebrow: "Send", title: "Sent", sub: "On its way", theme: "swap" },
  sweep: { eyebrow: "Clean wallet", title: "Dust swept", sub: "Leftovers turned into stocks", theme: "earn" },
  guard: { eyebrow: "Loan Guard", title: "Loan Guard is on", sub: "It follows the rules you set", theme: "borrow" },
  weekend: { eyebrow: "Weekend stop", title: "Weekend stop is set", sub: "It follows the rules you set", theme: "borrow" },
  autopilot: { eyebrow: "Autopilot", title: "Autopilot is on", sub: "Your plan runs on schedule", theme: "rotate" },
  agent: { eyebrow: "Spend agent", title: "Agent is set", sub: "It stays inside your limits", theme: "rotate" },
  crew: { eyebrow: "Crew", title: "You're in the crew", sub: "Your deposit is in", theme: "big7" },
  withdraw: { eyebrow: "Vault", title: "Moved to your wallet", sub: "Your stocks are in your wallet now", theme: "swap" },
};

const BASKET_THEME: Record<string, { theme: string; sub: string }> = {
  big7: { theme: "big7", sub: "Seven names, one move" },
  "ai-bubble": { theme: "ai", sub: "You're early to the build-out" },
  "ipo-szn": { theme: "ipo", sub: "First in line" },
  "port-elon": { theme: "elon", sub: "Built for the frontier" },
  "crypto-bros": { theme: "crypto", sub: "Onchain and in it" },
};

// Founding years only. Plain, checkable facts about the company behind each stock.
const FACTS: Record<string, string> = {
  AAPL: "Apple was founded in 1976.",
  MSFT: "Microsoft was founded in 1975.",
  GOOGL: "Google was founded in 1998.",
  AMZN: "Amazon was founded in 1994.",
  META: "Facebook launched in 2004.",
  NVDA: "NVIDIA was founded in 1993.",
  TSLA: "Tesla was founded in 2003.",
  MSTR: "MicroStrategy was founded in 1989.",
  CRCL: "Circle was founded in 2013.",
  SPCX: "SpaceX was founded in 2002.",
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
  if (!kind) {
    return (
      <div className={`ok-box${center ? " ok-center" : ""}`} role="status">
        <div className="ok-head">
          <SuccessCheck />
          <span>Successful</span>
        </div>
        {line && <div className="ok-line">{line}</div>}
      </div>
    );
  }

  const c = COPY[kind];
  const b = basket ? findBasket(basket) : undefined;
  const bt = b ? BASKET_THEME[b.id] : undefined;
  const syms = chips ?? (b ? b.legs.map((l) => tick(l.symbol)) : []);
  const withFact = syms.filter((s) => FACTS[s]);
  // Same fact for the same card on re-render; varies between baskets and amounts.
  const fact = (kind === "buy" || kind === "rotate") && withFact.length ? FACTS[withFact[Math.floor((amount ?? 0) * 100) % withFact.length]] : undefined;
  const theme = kind === "buy" || kind === "rotate" ? bt?.theme ?? c.theme : c.theme;
  const heading = title ?? (kind === "buy" && b ? `Welcome to ${b.name}` : c.title);
  const date = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className={`rc rc-${theme}`} role="status">
      <div className="rc-top">
        <span>Stock Port</span>
        <span>{c.eyebrow}</span>
      </div>
      <div className="rc-ok">
        <SuccessCheck size={18} />
        <span>Successful</span>
      </div>
      <div className="rc-title">{heading}</div>
      <div className="rc-sub">{sub ?? (kind === "buy" && bt ? bt.sub : c.sub)}</div>
      {amount !== undefined && <div className="rc-amt">${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>}
      {syms.length > 0 && (
        <div className="rc-chips">
          {syms.slice(0, 8).map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
      )}
      {line && <div className="rc-line">{line}</div>}
      {fact && (
        <div className="rc-fact">
          <b>Did you know</b>
          {fact}
        </div>
      )}
      <div className="rc-foot">
        <span>{date}</span>
        <span>Base</span>
      </div>
    </div>
  );
}
