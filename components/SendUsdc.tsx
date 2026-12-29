"use client";
/**
 * Send USDC from your wallet to any address on Base: another wallet, or your exchange's Base USDC
 * deposit address to cash out there. One plain USDC transfer, reviewed first.
 */
import { useRef, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { encodeFunctionData, erc20Abi, isAddressEqual, parseUnits, zeroAddress, type Address, type Hash } from "viem";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { readAddress } from "@/lib/address";
import { USDC_BASE } from "@/lib/constants";
import { withBuilderCode } from "@/lib/attribution";
import { resolveSigner } from "@/lib/signer";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { waitMined } from "@/lib/waitMined";
import { reportTxs } from "@/lib/reportTx";
import { usd } from "@/lib/format";
import Success from "@/components/Success";
import { AssetButton, AssetField, AssetPanel, AssetQuick, inputAmount } from "@/components/AssetPanel";
import ReviewSheet from "@/components/ReviewSheet";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useUsdcBalance } from "@/hooks/useUsdcBalance";
import { useTr } from "@/components/LangProvider";

export default function SendUsdc() {
  const tr = useTr();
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
      const read = readAddress(to);
      if ("error" in read) throw new Error(read.error);
      const dest = read.address;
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

  const sending = useRef(false); // set at once, so a fast second tap can't send twice
  const send = async () => {
    if (!review || !address || sending.current) return;
    sending.current = true;
    setError(undefined);
    try {
      const wc = await resolveSigner(walletClient);
      if ((await wc.getChainId()) !== base.id) await wc.switchChain({ id: base.id });
      setStep("Confirm in your wallet");
      const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [review.to, review.raw] });
      const h = await wc.sendTransaction({ account: address, chain: base, ...(await gasFor(address, { to: USDC_BASE, data })), to: USDC_BASE, data: withBuilderCode(data) });
      setStep("Waiting for Base confirmation");
      const r = await waitMined(h);
      if (r.status !== "success") throw new Error(`The transfer reverted (${h}). Your USDC didn't move.`);
      setHash(r.transactionHash);
      reportTxs([r.transactionHash]);
    } catch (e) {
      if (!isUserRejection(e)) setError(shortError(e));
    } finally {
      sending.current = false;
      setStep(undefined);
    }
  };

  if (hash && review) {
    return (
      <section className="card pad" aria-label={tr("Send")}>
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
        >{tr("Send more")}</button>
      </section>
    );
  }

  const n = Number(amt);
  const short = held !== undefined && n > Number(held) / 1e6;
  return (
    <section className="card pad" aria-label={tr("Send")}>
      <AssetPanel
        label="You send"
        value={amt}
        onChange={setAmt}
        disabled={!!review}
        quick={!!held && <AssetQuick onPick={(p) => setAmt(inputAmount((held * BigInt(p)) / 100n, 6))} disabled={!!review} />}
        right={address && <>{tr.rich("Balance {0}", held === undefined ? "…" : usd(Number(held) / 1e6))}</>}
      >
        <AssetButton symbol="USDC" sub="Base" network="/networks/base.svg" />
      </AssetPanel>
      <div style={{ height: 6 }} />
      <AssetField label="To" placeholder="Base address" value={to} onChange={setTo} disabled={!!review} />
      {!address ? (
        <div style={{ marginTop: 18 }}>
          <ConnectPrompt text="Connect your wallet to send." />
        </div>
      ) : (
        <button type="button" className="btn btn-blue ax-cta" onClick={check} disabled={!(n > 0) || short || !to.trim() || !!review}>
          {!(n > 0) ? tr("Enter an amount") : short ? tr("Not enough USDC") : !to.trim() ? tr("Enter an address") : tr("Review")}
        </button>
      )}
      {review && (
        <ReviewSheet
          title="Send"
          payLabel="You send"
          pay={[{ symbol: "USDC", amount: usd(Number(review.raw) / 1e6) }]}
          rows={[["Network", "Base"]]}
          cta={step ?? "Confirm in wallet"}
          busy={!!step}
          onConfirm={send}
          onClose={() => !step && setReview(undefined)}
        >
          <div className="rv-side">
            <span className="rv-label">{tr("To")}</span>
            <span className="num" style={{ wordBreak: "break-all" }}>
              {tr(review.to)}
            </span>
          </div>
          {review.contract && (
            <p className="err" style={{ margin: 0 }}>{tr("This address is a contract, not a wallet.")}</p>
          )}
          {error && (
            <p className="err" role="alert" style={{ margin: 0 }}>
              {tr(error)}
            </p>
          )}
        </ReviewSheet>
      )}
      {error && !review && (
        <p className="err" role="alert">
          {tr(error)}
        </p>
      )}
    </section>
  );
}
