"use client";
/**
 * Sign in with email: Coinbase (CDP) sends a 6-digit code, and the first sign-in creates a smart account on Base.
 * No extension or seed phrase. Once the code is verified the CDP connector connects through wagmi like any wallet.
 */
import { useState } from "react";
import { useConnect } from "wagmi";
import { signInWithEmail, verifyEmailOTP } from "@coinbase/cdp-core";
import { CDP_CONNECTOR_ID } from "@coinbase/cdp-wagmi";

const field = { width: "100%", minWidth: 0 } as const;

export default function EmailSignIn({ onDone }: { onDone?: () => void }) {
  const { connectors, connectAsync } = useConnect();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [flowId, setFlowId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const cdp = connectors.find((c) => c.id === CDP_CONNECTOR_ID);
  if (!cdp) return null;

  const send = async () => {
    setErr(undefined);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr("Enter a valid email address.");
    setBusy(true);
    try {
      const r = await signInWithEmail({ email: email.trim() });
      setFlowId(r.flowId);
    } catch (e) {
      setErr(msg(e, "Couldn't send the code. Try again in a minute."));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!flowId) return;
    setErr(undefined);
    if (!/^\d{6}$/.test(code.trim())) return setErr("Enter the 6-digit code from the email.");
    setBusy(true);
    try {
      await verifyEmailOTP({ flowId, otp: code.trim() });
      // The connector usually connects by itself after sign-in; this makes sure wagmi picks it up.
      await connectAsync({ connector: cdp }).catch(() => undefined);
      onDone?.();
    } catch (e) {
      setErr(msg(e, "That code didn't work. Check it, or send a new one."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void (flowId ? verify() : send());
      }}
      style={{ display: "grid", gap: 8, padding: "8px 12px 4px" }}
    >
      <div className="eyebrow">{flowId ? `Code sent to ${email.trim()}` : "No wallet? Use your email"}</div>
      <div style={{ display: "grid", gap: 8 }}>
        {flowId ? (
          <input
            className="input num"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6-digit code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            style={field}
            autoFocus
          />
        ) : (
          <input
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={field}
          />
        )}
        <button type="submit" className="btn btn-blue" disabled={busy} aria-busy={busy || undefined}>
          {busy ? "…" : flowId ? "Verify" : "Send code"}
        </button>
      </div>
      {flowId && (
        <button
          type="button"
          className="linkish"
          style={{ justifySelf: "start", fontSize: 12 }}
          onClick={() => {
            setFlowId(undefined);
            setCode("");
            setErr(undefined);
          }}
        >
          Use a different email
        </button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--g60)" }}>
        Creates a wallet on Base for you, secured by Coinbase. Only you can use it.
      </p>
      {err && (
        <p className="err" role="alert" style={{ margin: 0, fontSize: 12 }}>
          {err}
        </p>
      )}
    </form>
  );
}

function msg(e: unknown, fallback: string) {
  const m = (e as Error)?.message ?? "";
  if (/rate|too many/i.test(m)) return "Too many tries. Wait a minute and try again.";
  if (/origin|cors|not allowed|domain/i.test(m)) return "Email sign-in isn't switched on for this site yet.";
  return fallback;
}
