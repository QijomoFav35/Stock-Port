/** Cards that need a wallet point to the one Connect button in the top bar instead of showing their own. */
export default function ConnectPrompt({ text = "Connect your wallet with the button at the top to continue." }: { text?: string }) {
  return <p className="muted" style={{ margin: 0, fontSize: 14, textAlign: "center" }}>{text}</p>;
}
