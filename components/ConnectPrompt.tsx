"use client";
/**
 * Cards that need a wallet don't get their own Connect button: the prompt is a link that opens
 * the one Connect tray in the top bar (ConnectButton listens for this event).
 */
export const OPEN_CONNECT = "sp:open-connect";
export const openConnect = () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
  window.dispatchEvent(new Event(OPEN_CONNECT));
};

export default function ConnectPrompt({ text = "Connect your wallet to continue." }: { text?: string }) {
  return (
    <p style={{ margin: 0, fontSize: 14, textAlign: "center" }}>
      <button type="button" className="linkish" onClick={openConnect} style={{ fontSize: 14, fontWeight: 600 }}>
        {text}
      </button>
    </p>
  );
}
