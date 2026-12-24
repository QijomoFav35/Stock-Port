"use client";
/**
 * Send USDC from your wallet to any address on Base: another wallet, or your exchange's Base USDC
 * deposit address to cash out there. One plain USDC transfer, reviewed first.
 */
import { useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { encodeFunctionData, erc20Abi, getAddress, isAddress, isAddressEqual, parseUnits, zeroAddress, type Address, type Hash } from "viem";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { USDC_BASE } from "@/lib/constants";
import { withBuilderCode } from "@/lib/attribution";
import { resolveSigner } from "@/lib/signer";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { reportTxs } from "@/lib/reportTx";
import { usd } from "@/lib/format";
import Success from "@/components/Success";
import { AssetButton, AssetField, AssetLines, AssetPanel, AssetQuick, inputAmount } from "@/components/AssetPanel";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";

export default function SendUsdc() {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [review, setReview] = useState<{ to: Address; raw: bigint; contract: boolean }>();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hash, setHash] = useState<Hash>();
  const held = useUsdcBalance(address, hash);

  const check = async () => {
    setError(undefined);
    try {
      if (!address) throw new Error("Connect your wallet to continue.");
      const t = to.trim();
      if (!isAddress(t, { strict: false })) throw new Error("That isn't a valid Base address. It starts with 0x and has 42 characters.");
      const dest = getAddress(t);
      if (isAddressEqual(dest, zeroAddress) || isAddressEqual(dest, USDC_BASE)) throw new Error("That address would burn the USDC. Check it again.");
      if (isAddressEqual(dest, address)) throw new Error("That's your own wallet.");
      let raw: bigint;
      try {
        raw = parseUnits(amt.trim(), 6);
      } catch {
        throw new Error("Enter an amount, like 25 or 25.50.");
      }
      if (raw <= 0n) throw new Error("Enter an amount above $0.");
      const now = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (raw > now) throw new Error("That's more USDC than this wallet holds.");
      const code = await publicClient.getCode({ address: dest });
      setReview({ to: dest, raw, contract: Boolean(code && code !== "0x") });
    } catch (e) {
      setError(shortError(e));
    }
  };

  const send = async () => {
    if (!review || !address) return;
    setError(undefined);
    try {
      const wc = await resolveSigner(walletClient);
      if ((await wc.getChainId()) !== base.id) await wc.switchChain({ id: base.id });
      setStep("Confirm in your wallet");
      const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [review.to, review.raw] });
      const h = await wc.sendTransaction({ account: address, chain: base, ...(await gasFor(address, { to: USDC_BASE, data })), to: USDC_BASE, data: withBuilderCode(data) });
      setStep("Waiting for Base confirmation");
      const r = await publicClient.waitForTransactionReceipt({ hash: h });
      if (r.status !== "success") throw new Error(`The transfer reverted (${h}). Your USDC didn't move.`);
      setHash(h);
      reportTxs([h]);
    } catch (e) {
      if (!isUserRejection(e)) setError(shortError(e));
    } finally {
      setStep(undefined);
    }
  };

  if (hash && review) {
    return (
      <section className="card pad" aria-label="Send">
        <Success kind="send" amount={Number(review.raw) / 1e6} line={`To ${review.to}`} />
        <button
          type="button"
          className="btn btn-ghost ax-cta"
          onClick={() => {
            setHash(undefined);
            setReview(undefined);
            setAmt("");
            setTo("");
          }}
        >
          Send more
        </button>
      </section>
    );
  }

  const n = Number(amt);
  const short = held !== undefined && n > Number(held) / 1e6;
  return (
    <section className="card pad" aria-label="Send">
      <AssetPanel
        label="You send"
        value={amt}
        onChange={setAmt}
        disabled={!!review}
        quick={!!held && <AssetQuick onPick={(p) => setAmt(inputAmount((held * BigInt(p)) / 100n, 6))} disabled={!!review} />}
        foot={n > 0 ? usd(n) : undefined}
        right={address && <>Balance {held === undefined ? "…" : usd(Number(held) / 1e6)}</>}
      >
        <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
      </AssetPanel>
      <div style={{ height: 6 }} />
      <AssetField label="To, a Base address" placeholder="0x…" value={to} onChange={setTo} disabled={!!review} />
      <p className="ax-note">
        A wallet, or your exchange&apos;s USDC deposit address <b>on the Base network</b>. The wrong network can lose the funds.
      </p>
      {review ? (
        <>
          <AssetLines
            rows={[
              ["Send", `${usd(Number(review.raw) / 1e6)} USDC`],
              ["Network", "Base"],
            ]}
          />
          <p className="num" style={{ margin: "12px 4px 0", fontSize: 14, wordBreak: "break-all" }}>
            To {review.to}
          </p>
          {review.contract && <p className="err">This address is a contract, not a regular wallet. Only send if you know it accepts USDC on Base.</p>}
          <p className="ax-note">Check the address character by character. A transfer can&apos;t be undone.</p>
          <button type="button" className="btn btn-blue ax-cta" onClick={send} disabled={!!step} aria-busy={!!step || undefined}>
            {step ?? "Send in wallet"}
          </button>
          <button type="button" className="btn btn-ghost ax-cta" style={{ marginTop: 8 }} onClick={() => setReview(undefined)} disabled={!!step}>
            Edit
          </button>
        </>
      ) : !address ? (
        <div style={{ marginTop: 18 }}>
          <ConnectPrompt text="Connect your wallet to send." />
        </div>
      ) : (
        <button type="button" className="btn btn-blue ax-cta" onClick={check} disabled={!(n > 0) || short || !to.trim()}>
          {!(n > 0) ? "Enter an amount" : short ? "Not enough USDC" : !to.trim() ? "Enter an address" : "Review"}
        </button>
      )}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
