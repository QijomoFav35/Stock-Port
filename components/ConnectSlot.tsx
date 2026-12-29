"use client";
/** Top bar Connect: a plain button until the wallet code is needed, then the real ConnectButton in the same place. */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Icon from "@/components/Icon";
import { privyLogin, usePrivyState } from "@/lib/privyBus";
import { hadSession, useWalletWanted } from "@/lib/walletBus";
import { warmSignIn } from "@/lib/walletWarm";
import { useTr } from "@/components/LangProvider";

function Plain() {
  const tr = useTr();
  const { opening } = usePrivyState();
  const [had, setHad] = useState(false);
  useEffect(() => setHad(hadSession()), []);
  if (had && !opening) {
    return (
      <button className="btn btn-ghost btn-sm" style={{ whiteSpace: "nowrap" }} disabled aria-busy="true">{tr("Reconnecting…")}</button>
    );
  }
  return (
    <button className="btn btn-blue btn-sm" onClick={() => privyLogin()} onPointerEnter={warmSignIn} aria-busy={opening || undefined}>
      <Icon name="ph-wallet" size={18} />
      {opening ? tr("Opening…") : tr("Connect")}
    </button>
  );
}

const ConnectIsland = dynamic(() => import("@/components/ConnectIsland"), { ssr: false, loading: Plain });

export default function ConnectSlot() {
  return <div>{useWalletWanted() ? <ConnectIsland /> : <Plain />}</div>;
}
