"use client";
/**
 * Wallet connect button on plain wagmi (OnchainKit is deprecated: docs.base.org/onchainkit).
 * Lists every configured connector (Base Account first, then injected wallets).
 */
import EmailSignIn from "@/components/EmailSignIn";
import { isUserRejection } from "@/lib/walletCaps";
import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import Icon from "@/components/Icon";
import type { IconName } from "@/lib/icons";
import { OPEN_CONNECT } from "@/components/ConnectPrompt";
import WalletMenu from "@/components/WalletMenu";

/** Wallets we list, in this order. Anything else an extension announces is hidden. */
const WALLET_ORDER: { key: string; match: (id: string, name: string) => boolean }[] = [
  { key: "base", match: (id, n) => id === "baseAccount" || /base account/i.test(n) },
  { key: "metamask", match: (id, n) => id === "metaMask" || id === "io.metamask" || /metamask/i.test(n) },
  { key: "coinbase", match: (id, n) => id === "com.coinbase.wallet" || /coinbase/i.test(n) },
  { key: "rabby", match: (id, n) => id === "io.rabby" || /rabby/i.test(n) },
  { key: "phantom", match: (id, n) => id === "app.phantom" || /phantom/i.test(n) },
  { key: "rainbow", match: (id, n) => id === "me.rainbow" || /rainbow/i.test(n) },
  { key: "trust", match: (id, n) => id === "com.trustwallet.app" || /trust wallet/i.test(n) },
  { key: "okx", match: (id, n) => id === "com.okex.wallet" || /okx/i.test(n) },
  { key: "zerion", match: (id, n) => id === "io.zerion.wallet" || /zerion/i.test(n) },
  { key: "walletconnect", match: (id) => id === "walletConnect" },
  { key: "browser", match: (id) => id === "injected" },
];

/** Popular wallets only, one entry each, in WALLET_ORDER. */
function pickConnectors<T extends { id: string; name: string }>(all: readonly T[]): T[] {
  const out: T[] = [];
  for (const w of WALLET_ORDER) {
    const found = all.filter((c) => w.match(c.id, c.name));
    // Prefer the wallet's own EIP-6963 entry (it has the real icon and provider) over the generic one.
    const best = found.find((c) => c.id.includes(".")) ?? found[0];
    if (best) out.push(best);
  }
  // A generic "Browser wallet" is only useful when no named wallet was found.
  const named = out.filter((c) => c.id !== "injected" && c.id !== "baseAccount" && c.id !== "walletConnect");
  return named.length ? out.filter((c) => c.id !== "injected") : out;
}

/**
 * Phones have no wallet extension, so an injected wallet can't connect from Safari or Chrome.
 * There we offer each wallet app's own link, which opens this page inside that app's browser, where it can connect.
 * On desktop without an extension, WalletConnect shows a QR code instead.
 */
const APP_LINKS: { name: string; icon: IconName; href: (url: string) => string }[] = [
  // Host and path only, never the query: MetaMask's link service reads its own parameters from it.
  { name: "MetaMask", icon: "w-metamask", href: (u) => `https://metamask.app.link/dapp/${encodeURI(new URL(u).host + new URL(u).pathname)}` },
  { name: "Coinbase Wallet", icon: "w-coinbase", href: (u) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(u)}` },
  { name: "Trust Wallet", icon: "ph-wallet", href: (u) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(u)}` },
  { name: "Phantom", icon: "w-phantom", href: (u) => `https://phantom.app/ul/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(new URL(u).origin)}` },
];

function walletIcon(name: string): IconName {
  const n = name.toLowerCase();
  if (n.includes("base") || n.includes("coinbase")) return "w-coinbase";
  if (n.includes("metamask")) return "w-metamask";
  if (n.includes("rabby")) return "w-rabby";
  if (n.includes("rainbow")) return "w-rainbow";
  if (n.includes("phantom")) return "w-phantom";
  return "ph-wallet";
}

export default function ConnectButton({ className = "", full = false }: { className?: string; full?: boolean }) {
  const { address, isConnected, status } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect, disconnectAsync } = useDisconnect();
  const [open, setOpen] = useState(false);
  // undefined until mounted, so the server render matches the first client render.
  const [hasWallet, setHasWallet] = useState<boolean>();
  const [here, setHere] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // A wallet can announce itself (EIP-6963) without setting window.ethereum, so count those too.
    setHasWallet(!!(window as { ethereum?: unknown }).ethereum || connectors.some((c) => c.id.includes(".")));
    setHere(window.location.origin + window.location.pathname);
  }, [open, connectors]);
  // The tray closes on Escape or a tap anywhere outside it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  // "Connect your wallet" links in cards open this same tray (only the top bar one listens).
  useEffect(() => {
    if (full) return;
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_CONNECT, onOpen);
    return () => window.removeEventListener(OPEN_CONNECT, onOpen);
  }, [full]);

  // A wallet can get stuck half-connected (status "reconnecting" with an address). Offer a clean reset.
  if (!isConnected && address && (status === "reconnecting" || status === "connecting")) {
    return (
      <button onClick={() => disconnectAsync().catch(() => {}).finally(() => setOpen(true))} className={`btn btn-ghost btn-sm ${className}`}>
        Reconnecting… tap to reset
      </button>
    );
  }

  if (isConnected && address) {
    return (
      <WalletMenu address={address} className={className} onDisconnect={() => disconnect()} />
    );
  }

  return (
    <div ref={box} className={className} style={{ position: "relative", width: full ? "100%" : undefined }}>
      <button aria-busy={Boolean(isPending) || undefined}
        onClick={() => setOpen((o) => !o)}
        disabled={isPending}
        className={`btn btn-blue ${full ? "" : "btn-sm"}`}
        style={{ width: full ? "100%" : undefined }}
        aria-expanded={open}
      >
        <Icon name="ph-wallet" size={18} />
        {isPending ? "Connecting…" : "Connect"}
      </button>
      {open && (
        <div
          className="card"
          style={{ position: "absolute", right: 0, zIndex: 40, marginTop: 8, width: "100%", minWidth: "min(260px, calc(100vw - 32px))", padding: 8 }}
        >
          <div className="eyebrow" style={{ padding: "8px 12px" }}>
            Connect a wallet
          </div>
          {pickConnectors(connectors)
            // With no wallet in this browser, only Base Account (passkey) can connect here.
            .filter((c) => hasWallet !== false || c.id === "baseAccount" || c.id === "walletConnect" || /base account/i.test(c.name))
            .map((c, i) => (
            <button
              key={c.uid}
              onClick={() => {
                setOpen(false);
                connect({ connector: c });
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                width: "100%",
                padding: "12px",
                border: 0,
                borderRadius: 12,
                background: "transparent",
                font: "600 15px var(--font-montserrat), sans-serif",
                color: "var(--ink)",
                cursor: "pointer",
                textAlign: "left",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--raised)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              {walletIcon(c.name) === "ph-wallet" && c.icon ? (
                // The wallet's own logo, announced by its extension (EIP-6963).
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.icon} alt="" width={24} height={24} style={{ borderRadius: 6 }} />
              ) : (
                <Icon name={walletIcon(c.name)} size={24} />
              )}
              <span style={{ flex: 1 }}>{c.name === "Injected" ? "Browser wallet" : c.name}</span>
              {i === 0 && (
                <span className="tag" style={{ background: "var(--lime)", color: "var(--ink)", fontSize: 11, padding: "2px 8px" }}>
                  Recommended
                </span>
              )}
            </button>
          ))}
          {/* Off until the site's domains are allowed in CDP Portal; set NEXT_PUBLIC_EMAIL_SIGNIN=1 on Render to turn it on. */}
          {process.env.NEXT_PUBLIC_EMAIL_SIGNIN === "1" && <EmailSignIn onDone={() => setOpen(false)} />}
          {hasWallet === false && here && (
            <>
              <div className="eyebrow" style={{ padding: "12px 12px 4px" }}>
                Or open in your wallet app
              </div>
              {APP_LINKS.map((w) => (
                <a
                  key={w.name}
                  href={w.href(here)}
                  style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, color: "var(--ink)", textDecoration: "none", font: "600 15px var(--font-montserrat), sans-serif" }}
                >
                  <Icon name={w.icon} size={24} />
                  <span style={{ flex: 1 }}>{w.name}</span>
                  <Icon name="ph-arrow-up-right" size={16} />
                </a>
              ))}
              <p style={{ fontSize: 12, color: "var(--g60)", padding: "4px 12px", margin: 0 }}>
                Another wallet, like Rainbow? Open its browser and paste this page&apos;s link.{" "}
                <button
                  className="linkish"
                  onClick={() =>
                    navigator.clipboard?.writeText(here).then(
                      () => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      },
                      () => undefined,
                    )
                  }
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
              </p>
            </>
          )}
          <p style={{ display: "flex", gap: 8, fontSize: 12, color: "var(--g60)", padding: "8px 12px 4px", margin: 0 }}>
            <span style={{ color: "var(--green)" }}>
              <Icon name="ph-shield-check" size={16} />
            </span>
            Connecting is read-only. Nothing moves until you sign.
          </p>
        </div>
      )}
      {/* Closing the wallet or rejecting the connection is a choice, not an error: show nothing. */}
      {error && !isUserRejection(error) && !/rejected|denied|cancel|closed|reset/i.test(error.message) && (
        <p className="err" role="alert" style={{ marginTop: 6, fontSize: 12 }}>
          {/already connected/i.test(error.message) ? "Your wallet is already connected. Refresh the page." : error.message.split("\n")[0]}
        </p>
      )}
    </div>
  );
}
