"use client";
import EligibilityText from "@/components/EligibilityText";
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import ReviewPanel from "@/components/ReviewPanel";
import BatchHint from "@/components/BatchHint";
import SafetyNote from "@/components/SafetyNote";
import ShareButtons from "@/components/ShareButtons";
import Icon from "@/components/Icon";
import GeoBlocked from "@/components/GeoBlocked";
import Link from "next/link";
import { usePortBundle } from "@/hooks/usePortBundle";
import { MAX_PORT_USDC, MIN_PORT_USDC } from "@/lib/constants";
import { privyFund } from "@/lib/privyBus";

const ATTEST_KEY = "sp_attest_non_us";
const PRESETS = [1, 5, 25, 100];

export default function PortCard({ geoBlocked, basket }: { geoBlocked: boolean; basket: { id: string; name: string } }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { port, confirm, cancel, plan, status, step, error, result, builderCodeConfigured } = usePortBundle(walletClient, address);
  const [amount, setAmount] = useState("25");
  const [attest, setAttest] = useState(false);

  useEffect(() => {
    try {
      setAttest(localStorage.getItem(ATTEST_KEY) === "1");
    } catch {}
  }, []);
  const onAttest = (v: boolean) => {
    setAttest(v);
    try {
      localStorage.setItem(ATTEST_KEY, v ? "1" : "0");
    } catch {}
  };

  const n = Number(amount);
  const validAmount = n >= MIN_PORT_USDC && n <= MAX_PORT_USDC;
  const busy = status === "quoting" || status === "signing" || status === "confirming" || status === "pending";

  if (geoBlocked) {
    return (
      <GeoBlocked />
    );
  }

  if (result) {
    const spent = Number(result.quote.totalUsdc) / 1e6;
    return (
      <section className="card pad" style={{ textAlign: "center" }}>
        <div
          style={{
            width: 88,
            height: 88,
            borderRadius: 44,
            background: "var(--blue)",
            color: "#fff",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 0 0 10px rgba(0,0,255,.12)",
          }}
        >
          <Icon name="ph-check" size={40} />
        </div>
        <h3 className="disp" style={{ fontSize: "clamp(30px, 9vw, 40px)", margin: "24px 0 0" }}>
          You&apos;re in.
        </h3>
        <p className="muted" style={{ marginTop: 8 }}>
          Your bag now matches the basket. ${spent.toFixed(2)}
          {result.mode === "batch" ? " in one batched tx." : ` in ${result.txHashes.length} txs.`}
        </p>
        <ShareButtons hashes={result.txHashes} spent={spent} basket={basket} />
        <Link href="/borrow" className="btn btn-ghost" style={{ marginTop: 14, width: "100%" }}>
          Borrow USDC against it, keep the stock →
        </Link>
        <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
          It&apos;s in your wallet. <Link href="/dashboard">View your portfolio</Link> or{" "}
          <a href={`/baskets?basket=${basket.id}&mode=sell`}>sell back to USDC</a> any time.
        </p>
        <div style={{ marginTop: 16, display: "grid", gap: 4, fontSize: 14 }}>
          {result.txHashes.map((h, i) => (
            <a key={h} href={`https://basescan.org/tx/${h}`} target="_blank" rel="noreferrer" style={{ display: "inline-flex", gap: 4, justifyContent: "center", alignItems: "center" }}>
              View tx {result.txHashes.length > 1 ? i + 1 : ""} on Basescan <Icon name="ph-arrow-up-right" size={14} />
            </a>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section id="port" className="card pad">
      <div className="eyebrow">Buy {basket.name}</div>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginTop: 16,
          paddingBottom: 12,
          borderBottom: "2px solid var(--blue)",
          cursor: "text",
        }}
      >
        <span className="num" style={{ fontSize: "clamp(40px, 13vw, 56px)", lineHeight: 1 }}>
          $
        </span>
        <input
          inputMode="decimal"
          aria-label="Amount in USDC"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
          disabled={busy || status === "review"}
          className="num"
          style={{ fontSize: "clamp(40px, 13vw, 56px)", lineHeight: 1, border: 0, outline: "none", background: "transparent", width: "100%", minWidth: 0, color: "var(--ink)", padding: 0 }}
        />
        <span
          className="nowrap"
          style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 999, background: "var(--raised)", fontWeight: 600, fontSize: 15 }}
        >
          <Icon name="tok-usdc" size={20} />
          USDC
        </span>
      </label>
      <div style={{ fontSize: 13, color: "var(--g60)", marginTop: 8 }}>
        Min ${MIN_PORT_USDC}, max ${MAX_PORT_USDC}. Type an amount or tap one.
      </div>
      {address && (
        <div style={{ fontSize: 13, color: "var(--g60)", marginTop: 4 }}>
          No USDC on Base?{" "}
          <button type="button" className="linkish" onClick={() => privyFund({ address, amount: validAmount ? amount : "25" })}>
            Add USDC
          </button>{" "}
          or <a href="/dashboard/swap">swap ETH</a>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap" }}>
        {PRESETS.filter((p) => p <= MAX_PORT_USDC).map((p) => (
          <button key={p} className={`amt ${Number(amount) === p ? "on" : ""}`} onClick={() => setAmount(String(p))} disabled={busy || status === "review"}>
            ${p}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 24, display: "grid", gap: 10, fontSize: 15, color: "var(--g60)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span>You get</span>
          <span className="num" style={{ color: "var(--ink)" }}>
            the basket&apos;s tokenized stock mix
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span>Gas</span>
          <span className="num" style={{ color: "var(--ink)" }}>
            ~$0.02
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span>Custody</span>
          <span style={{ color: "var(--ink)" }}>Your wallet (self-custody)</span>
        </div>
      </div>

      <label style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 22, minHeight: 44, fontSize: 14, color: "var(--g80)", cursor: "pointer" }}>
        <input type="checkbox" checked={attest} onChange={(e) => onAttest(e.target.checked)} style={{ width: 22, height: 22, flex: "none" }} />
        <EligibilityText />
      </label>

      {!builderCodeConfigured && (
        <p className="err" role="alert">Buying is paused right now.</p>
      )}

      <div style={{ marginTop: 12 }}>
        {!address ? (
          <ConnectPrompt />
        ) : status === "review" && plan ? (
          <>
            <ReviewPanel plan={plan} onConfirm={confirm} onCancel={cancel} />
            <BatchHint />
          </>
        ) : (
          <>
            <button aria-busy={Boolean(busy) || undefined}
              onClick={() => port(amount, { attestNonUS: attest, review: true, basketId: basket.id }).catch(() => {})}
              disabled={!attest || !validAmount || busy || !builderCodeConfigured}
              className="btn btn-blue"
              style={{ width: "100%", minHeight: 58, fontSize: 17, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {busy ? step ?? "Working…" : `Review tx · $${amount || 0}`}
            </button>
            {!attest && (
              <div style={{ textAlign: "center", fontSize: 13, color: "var(--g60)", marginTop: 8 }}>Tick the box above to continue</div>
            )}
          </>
        )}
      </div>

      {error && <p className="err" role="alert">{error}</p>}
      <SafetyNote />
    </section>
  );
}
