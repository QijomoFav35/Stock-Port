"use client";
/**
 * Privy's sign-in lives on another server. If a blocker or a bad connection keeps it from loading, Connect would open
 * nothing. After a short wait this tray opens instead, with the wallet extensions this browser has.
 */
import { useEffect, useState } from "react";
import { useAccount, useConnect } from "wagmi";
import { injected } from "wagmi/connectors";
import { base } from "wagmi/chains";
import { AssetRow, AssetSheet } from "@/components/AssetPanel";
import Icon from "@/components/Icon";
import { useOtherWallets, type OtherWallet } from "@/lib/bridgeClient";
import { setPrivyState, usePrivyState } from "@/lib/privyBus";
import { useTr } from "@/components/LangProvider";

const WAIT_MS = 12_000;

export default function WalletFallback() {
  const tr = useTr();
  const { ready, opening } = usePrivyState();
  const { isConnected } = useAccount();
  const [show, setShow] = useState(false);
  const [asking, setAsking] = useState("");
  const [error, setError] = useState("");
  const { connectAsync } = useConnect();
  const wallets = useOtherWallets();

  useEffect(() => {
    if (!opening || ready) return;
    const t = setTimeout(() => {
      (window as { __spLoginQueued?: boolean }).__spLoginQueued = false;
      setPrivyState({ opening: false });
      setError("");
      setShow(true);
    }, WAIT_MS);
    return () => clearTimeout(t);
  }, [opening, ready]);

  if (!show || isConnected) return null;
  const pick = async (w: OtherWallet) => {
    setAsking(w.id);
    setError("");
    try {
      await connectAsync({ connector: injected({ target: { id: w.id, name: w.name, icon: w.icon, provider: w.provider as never } }), chainId: base.id });
      setShow(false);
    } catch (e) {
      const code = (e as { code?: number }).code;
      setError(code === 4001 ? "Request canceled in your wallet." : `${w.name} didn't connect. Open it, unlock it, then try again.`);
    }
    setAsking("");
  };
  return (
    <AssetSheet title="Connect wallet" onClose={() => setShow(false)}>
      <div className="ax-list" style={{ minHeight: 0, height: "auto", flex: "0 1 auto" }}>
        {wallets.map((w) => (
          <AssetRow
            key={w.id}
            // eslint-disable-next-line @next/next/no-img-element
            logo={w.icon ? <img src={w.icon} alt="" width={34} height={34} style={{ borderRadius: 9 }} /> : <Icon name="ph-wallet" size={30} />}
            title={w.name}
            sub={asking === w.id ? "Confirm in your wallet" : undefined}
            onClick={() => void pick(w)}
          />
        ))}
      </div>
      {error && (
        <p className="err" role="alert">
          {tr(error)}
        </p>
      )}
      <p style={{ margin: 0, fontSize: 13, color: "var(--g60)" }}>{tr.rich("{0} An ad blocker or a weak connection can cause this. {1}", wallets.length ? "Email sign-in didn't load." : "The sign-in didn't load.", <button type="button" className="linkish" onClick={() => window.location.reload()}>{tr("Refresh the page")}</button>)}</p>
    </AssetSheet>
  );
}
