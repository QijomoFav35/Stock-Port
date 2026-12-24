"use client";
/** Dev only: register Stock Port's code on Veranta from the connected wallet. That wallet owns the code. Done once. */
import { useState } from "react";
import { useAccount, useChainId, useConfig, useWalletClient } from "wagmi";
import { getWalletClient } from "wagmi/actions";
import { base } from "viem/chains";
import type { Hex } from "viem";
import ConnectButton from "@/components/ConnectButton";
import { FEE_WALLET } from "@/lib/constants";
import { PERPS, PERPS_FEE_CAP_PCT } from "@/lib/perps";
import { publicClient } from "@/lib/publicClient";

const API = "https://tx-builder.veranta.xyz";
const NAME = "stockport";

export default function DeployPerps() {
  const { address } = useAccount();
  const chainId = useChainId();
  const { data: walletData } = useWalletClient();
  const config = useConfig();
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);

  if (process.env.NODE_ENV !== "development") return <main style={{ padding: 40 }}>Not found.</main>;

  async function register() {
    setBusy(true);
    setOut("Getting your wallet ready…");
    try {
      const wallet = walletData ?? (await getWalletClient(config, { chainId: base.id }).catch(() => undefined));
      if (!wallet || !address || !FEE_WALLET) throw new Error("Your wallet isn't ready. Refresh the page, connect again from the top right, then press Register.");
      const look = await fetch(`${API}/v2/builder-code?code=${NAME}`).then((r) => r.json());
      if (look?.data?.registered) {
        const ours = String(look.data.feeCollector).toLowerCase() === FEE_WALLET.toLowerCase();
        if (!ours) throw new Error(`"${NAME}" is taken by someone else. Pick another name in app/deploy-perps/page.tsx.`);
        setOut(`Already registered.\n\nAdd this to .env.local and Render:\nNEXT_PUBLIC_PERPS_CODE=${NAME}`);
        return;
      }
      const r = await fetch(`${API}/v2/misc/builder-code/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caller: address, code: NAME, feeCollector: FEE_WALLET, maxOpenFeePercent: PERPS_FEE_CAP_PCT, maxCloseFeePercent: PERPS_FEE_CAP_PCT, maxPnlCloseFeePercent: PERPS_FEE_CAP_PCT }),
      }).then((x) => x.json());
      // The registry's call holds the name, the fee wallet and the caps, in that order. Anything else is refused.
      const data = r?.data?.data as Hex | undefined;
      if (r?.data?.to?.toLowerCase() !== PERPS.feeRegistry.toLowerCase() || data?.slice(98, 138).toLowerCase() !== FEE_WALLET.slice(2).toLowerCase()) throw new Error("Veranta sent back something unexpected. Nothing was sent to your wallet.");
      setOut("Confirm in your wallet…");
      const hash = await wallet.sendTransaction({ account: address, chain: base, to: PERPS.feeRegistry, data });
      setOut(`Sent ${hash}. Waiting for the receipt…`);
      const rec = await publicClient.waitForTransactionReceipt({ hash, timeout: 300_000, pollingInterval: 2_000 });
      if (rec.status !== "success") throw new Error(`Registration failed in tx ${hash}`);
      setOut(`Registered.\n\nAdd this to .env.local and Render:\nNEXT_PUBLIC_PERPS_CODE=${NAME}\n\nhttps://basescan.org/tx/${hash}`);
    } catch (e) {
      setOut((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ padding: "40px 16px", maxWidth: 640, margin: "0 auto" }}>
      <h1 className="disp" style={{ fontSize: 28 }}>Register the perps fee</h1>
      <p className="muted" style={{ marginTop: 8, fontSize: 14 }}>
        Local dev only. Registers &quot;{NAME}&quot; on Veranta. The wallet you use here owns it and can change it later. Fees go to:{" "}
        {FEE_WALLET ?? "not set. Add NEXT_PUBLIC_FEE_WALLET to .env.local first."} The most it can ever charge is {PERPS_FEE_CAP_PCT}% per order.
      </p>
      <div style={{ marginTop: 20 }}>
        {!address ? (
          <ConnectButton full />
        ) : chainId !== base.id ? (
          <p className="err" role="alert">Switch your wallet to Base.</p>
        ) : (
          <button aria-busy={busy || undefined} className="btn btn-blue" style={{ width: "100%", height: 54 }} disabled={busy || !FEE_WALLET} onClick={register}>
            {busy ? "Working…" : "Register on Base"}
          </button>
        )}
      </div>
      {out && (
        <pre className="soft num" style={{ marginTop: 20, padding: 16, borderRadius: 14, whiteSpace: "pre-wrap", fontSize: 13 }}>
          {out}
        </pre>
      )}
    </main>
  );
}
