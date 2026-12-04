"use client";
/**
 * One wallet button for the whole site: the Connect button in the top bar. Cards that need a wallet show this
 * prompt, which opens that same top-bar tray instead of a second Connect button.
 */
export const OPEN_CONNECT = "sp:open-connect";

export default function ConnectPrompt({ text = "Connect your wallet to continue." }: { text?: string }) {
  return (
    <div style={{ display: "grid", gap: 10, justifyItems: "center", textAlign: "center" }}>
      {text && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{text}</p>}
      <button
        type="button"
        className="btn btn-blue"
        style={{ width: "100%", maxWidth: 320 }}
        onClick={() => {
          window.scrollTo({ top: 0, behavior: "smooth" });
          window.dispatchEvent(new Event(OPEN_CONNECT));
        }}
      >
        Connect wallet
      </button>
    </div>
  );
}
