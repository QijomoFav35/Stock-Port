"use client";
/**
 * The pieces every money card is made of (Buy, Sell, Swap, Rotate, Borrow, Loop, Earn, Send): the two panels, the arrow
 * between them, the asset button, the cost lines and the sheet that lists choices. One look, one place to change it.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { formatUnits } from "viem";
import AmountInput from "@/components/AmountInput";
import Icon from "@/components/Icon";
import EthLogo from "@/components/EthLogo";
import { stockIcon } from "@/lib/stockIcons";
import Glide from "@/components/Glide";
import { useTr } from "@/components/LangProvider";

/** A token's logo with its network in the corner. Tokens without a logo show their first letter. */
export function AssetLogo({ symbol, logo, network, size = 32 }: { symbol: string; logo?: string; network?: string; size?: number }) {
  // NVDAc and the other Stock Port stocks use the logos stored in this site.
  const own = /[A-Z]c$/.test(symbol) ? stockIcon(symbol) : symbol === "USDT" ? "/tokens/usdt.png" : undefined;
  return (
    <span className="ax-logo" style={{ width: size, height: size }}>
      <span className="ax-letter" aria-hidden="true">
        {symbol.slice(0, 1)}
      </span>
      {symbol === "USDC" ? (
        <span className="ax-img ax-usdc">
          <Icon name="tok-usdc" size={size} />
        </span>
      ) : symbol === "ETH" ? (
        <span className="ax-img">
          <EthLogo size={size} />
        </span>
      ) : (own ?? logo) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ax-img" src={own ?? logo} alt="" width={size} height={size} loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
      ) : null}
      {network && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ax-net" src={network} alt="" width={size / 2} height={size / 2} />
      )}
    </span>
  );
}

/** An amount for the input, cut to 8 decimals. Rounds down, so Max never asks for more than there is. */
export const inputAmount = (raw: bigint, decimals: number) => {
  const [whole, part = ""] = formatUnits(raw, decimals).split(".");
  const cut = part.slice(0, 8).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
};

/** A basket: its first three stocks, overlapping. */
export function AssetStack({ symbols, size = 32 }: { symbols: string[]; size?: number }) {
  const one = Math.round(size * 0.72);
  return (
    <span className="ax-stack" style={{ height: size }}>
      {symbols.slice(0, 3).map((s) => (
        <AssetLogo key={s} symbol={s} size={one} />
      ))}
    </span>
  );
}

const Caret = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The token pill. Without onClick it only names the token. */
export function AssetButton({ symbol, sub, icon, logo, network, onClick, disabled }: { symbol: string; sub: string; icon?: ReactNode; logo?: string; network?: string; onClick?: () => void; disabled?: boolean }) {
  const tr = useTr();
  const inner = (
    <>
      {tr(icon) ?? <AssetLogo symbol={symbol} logo={logo} network={network} />}
      <span className="ax-name">
        <b>{tr(symbol)}</b>
        <small>{tr(sub)}</small>
      </span>
      {onClick && <Caret />}
    </>
  );
  return onClick ? (
    <button type="button" className="ax-pick" onClick={onClick} disabled={disabled} aria-haspopup="dialog" aria-label={tr(`${symbol}, ${sub}. Change`)}>
      {inner}
    </button>
  ) : (
    <span className="ax-pick ax-fixed">{inner}</span>
  );
}

/** Long numbers get smaller type. When that isn't enough, the token button moves to its own line, so they are never cut off. */
const room = (v: string) => ({ minWidth: `min(${(v.length * 1.15 + 0.5).toFixed(1)}ch, calc(100% - 28px))` });
const size = (v: string) => (v.length > 10 ? " ax-xs" : v.length > 6 ? " ax-s" : "");

export function AssetPanel({ label, quick, right, value, onChange, disabled, pending, foot, unit, children }: { label: string; unit?: string; quick?: ReactNode; right?: ReactNode; value: string; onChange?: (v: string) => void; disabled?: boolean; pending?: boolean; foot?: string; children: ReactNode }) {
  const tr = useTr();
  return (
    <div className={`ax-panel${onChange ? " ax-edit" : ""}`}>
      <div className="ax-row ax-top">
        <span>{tr(label)}</span>
        {tr(quick)}
      </div>
      <div className="ax-row ax-main">
        {unit && <span className={`ax-unit num${size(unit + value)}${value ? "" : " ax-zero"}`}>{tr(unit)}</span>}
        {onChange ? (
          <AmountInput className={`ax-amt num${size((unit ?? "") + value)}`} placeholder="0" style={room(value)} aria-label={tr(label)} value={value} disabled={disabled} onValue={onChange} />
        ) : (
          <output className={`ax-amt num${size((unit ?? "") + value)}${pending ? " ax-wait" : ""}${value ? "" : " ax-zero"}`} aria-label={tr(label)} aria-busy={pending || undefined}>
            {value || "0"}
          </output>
        )}
        {children}
      </div>
      {(foot || right) && (
        <div className="ax-row ax-foot num">
          <span>{tr(foot)}</span>
          <span>{tr(right)}</span>
        </div>
      )}
    </div>
  );
}

const PARTS = [25, 50, 75, 100];
/** 25%, 50%, 75% and Max of what the wallet holds. With `dollars`, those amounts instead. */
export function AssetQuick({ onPick, disabled, dollars }: { onPick: (n: number) => void; disabled?: boolean; dollars?: number[] }) {
  const tr = useTr();
  return (
    <span className="ax-quick">
      {(dollars ?? PARTS).map((p) => (
        <button key={p} type="button" disabled={disabled} onClick={() => onPick(p)}>
          {dollars ? tr(`$${p}`) : p === 100 ? tr("Max") : tr(`${p}%`)}
        </button>
      ))}
    </span>
  );
}

/** Between the panels. With onClick it turns the direction around. */
export function AssetArrow({ onClick, disabled }: { onClick?: () => void; disabled?: boolean }) {
  const tr = useTr();
  const down = (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path d={onClick ? "M5.5 3v11m0 0L3 11.5M5.5 14 8 11.5M12.5 15V4m0 0L10 6.5M12.5 4 15 6.5" : "M9 3v12m0 0-4-4m4 4 4-4"} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <div className="ax-mid">
      {onClick ? (
        <button type="button" className="ax-arrow" onClick={onClick} disabled={disabled} aria-label={tr("Switch direction")}>
          {down}
        </button>
      ) : (
        <span className="ax-arrow">{down}</span>
      )}
    </div>
  );
}

/** A choice between two or three ways to use a card. */
export function AssetTabs<T extends string>({ label, tabs, on, onChange, disabled }: { label: string; tabs: readonly (readonly [T, string])[]; on: T; onChange: (v: T) => void; disabled?: boolean }) {
  const tr = useTr();
  return (
    <div role="tablist" aria-label={tr(label)} className="ax-tabs">
      <Glide id={label} />
      {tabs.map(([k, name]) => (
        <button key={k} type="button" role="tab" aria-selected={on === k} disabled={disabled} onClick={() => onChange(k)}>
          {tr(name)}
        </button>
      ))}
    </div>
  );
}

/** A panel for text, like an address. */
export function AssetField({ label, value, onChange, placeholder, disabled }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; disabled?: boolean }) {
  const tr = useTr();
  return (
    <label className="ax-panel ax-edit ax-field">
      <span className="ax-top">{tr(label)}</span>
      <input className="num" placeholder={tr(placeholder)} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} spellCheck={false} autoComplete="off" autoCapitalize="off" />
    </label>
  );
}

export function AssetLines({ rows }: { rows: [string, string][] }) {
  const tr = useTr();
  return (
    <dl className="ax-lines">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{tr(k)}</dt>
          <dd className="num">{tr(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One line that says the rate, and opens to the full cost. */
export function AssetDetails({ line, rows }: { line: string; rows: [string, string][] }) {
  const tr = useTr();
  return (
    <details className="ax-details">
      <summary>
        <span className="num">{tr(line)}</span>
        <span>{tr("Details")}{" "}<Caret />
        </span>
      </summary>
      <AssetLines rows={rows} />
    </details>
  );
}

/** A dialog with a title: centered on desktop, from the bottom on phones. */
export function AssetSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const tr = useTr();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab" || !box.current) return;
      const f = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, a[href]")];
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = scroll;
      back?.focus();
    };
  }, []);
  return (
    <div className="sheet-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet ax-sheet" role="dialog" aria-modal="true" aria-label={tr(title)} ref={box} tabIndex={-1}>
        <div className="ax-row">
          <span className="disp" style={{ fontSize: 20 }}>
            {tr(title)}
          </span>
          <button type="button" className="ax-close" onClick={onClose} aria-label={tr("Close")}>
            <Icon name="ph-x" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** One line in a sheet: logo, two lines of text, and a value on the right. */
export function AssetRow({ logo, title, sub, right, rightSub, on, onClick }: { logo: ReactNode; title: string; sub?: string; right?: string; rightSub?: string; on?: boolean; onClick: () => void }) {
  const tr = useTr();
  return (
    <button type="button" className={`ax-item${on ? " on" : ""}`} aria-pressed={on} onClick={onClick}>
      {tr(logo)}
      <span className="ax-name">
        <b>{tr(title)}</b>
        {sub && <small>{tr(sub)}</small>}
      </span>
      {right && (
        <span className="ax-name ax-end num">
          <b>{tr(right)}</b>
          {rightSub && <small>{tr(rightSub)}</small>}
        </span>
      )}
    </button>
  );
}
