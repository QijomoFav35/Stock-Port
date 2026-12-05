"use client";
/**
 * First visit guide: three steps from an empty wallet to a working port. Shown once per browser on the app
 * pages, closed with one tap, and never shown again after that.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { openConnect } from "@/components/ConnectPrompt";

const KEY = "sp-first-run-done";

const STEPS: [title: string, body: string, href: string, cta: string][] = [
  ["Connect a wallet on Base", "Base Account, MetaMask, Rabby, Rainbow or Phantom. Keep a little ETH for gas and some USDC.", "#connect", "Connect"],
  ["Buy a basket from $1", "Pick a theme, like Big 7. One review, one signature, and the stocks land in your wallet.", "/baskets#desk", "See baskets"],
  ["Earn or borrow", "Deposit your stocks to earn, or borrow USDC against them. Turn on Loan Guard for weekends.", "/borrow", "Borrow USDC"],
];

export default function FirstRun() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(localStorage.getItem(KEY) !== "1");
    } catch {
      setShow(false);
    }
  }, []);
  if (!show) return null;
  const close = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
  };
  return (
    <section className="firstrun card" aria-label="New here? Start in three steps">
      <div className="firstrun-head">
        <b>New here? Three steps.</b>
        <button type="button" className="firstrun-x" onClick={close} aria-label="Close the guide">
          ×
        </button>
      </div>
      <ol className="firstrun-steps">
        {STEPS.map(([title, body, href, cta], i) => (
          <li key={title}>
            <span className="firstrun-n num">{i + 1}</span>
            <div style={{ minWidth: 0 }}>
              <div className="firstrun-t">{title}</div>
              <p className="muted">{body}</p>
              {href === "#connect" ? (
                <button
                  type="button"
                  className="linkish"
                  onClick={() => {
                    close();
                    openConnect();
                  }}
                >
                  Connect your wallet
                </button>
              ) : (
                <Link href={href} onClick={close}>
                  {cta}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
