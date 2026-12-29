"use client";

import { useTr } from "@/components/LangProvider";
/**
 * Cards that need a wallet don't get their own Connect button: the prompt is a link that opens
 * the one Connect tray in the top bar (WalletHost listens for this event).
 */
export const OPEN_CONNECT = "sp:open-connect";
export const openConnect = () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
  window.dispatchEvent(new Event(OPEN_CONNECT));
};

export default function ConnectPrompt({ text = "Connect your wallet to continue." }: { text?: string }) {
  const tr = useTr();
  return (
    <p style={{ margin: 0, fontSize: 15, textAlign: "center" }}>
      <button type="button" className="linkish" onClick={openConnect} style={{ fontSize: 15, fontWeight: 600 }}>
        {tr(text)}
      </button>
    </p>
  );
}
