"use client";
/**
 * Send USDC from your wallet to any address on Base: another wallet, or your exchange's Base USDC
 * deposit address so you can cash out to your bank there. One plain USDC transfer, reviewed first.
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

export default function SendUsdc({ balance, onDone }: { balance: number; onDone?: () => void }) {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [review, setReview] = useState<{ to: Address; raw: bigint; contract: boolean }>();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hash, setHash] = useState<Hash>();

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
      const held = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (raw > held) throw new Error("That's more USDC than this wallet holds.");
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
      onDone?.();
    } catch (e) {
      if (!isUserRejection(e)) setError(shortError(e));
    } finally {
      setStep(undefined);
    }
  };

  if (hash && review) {
    return (
      <div className="soft" style={{ padding: 14, borderRadius: 14, fontSize: 14 }}>
        Sent {usd(Number(review.raw) / 1e6)} USDC to <span className="num">{review.to}</span>.{" "}
        <a href={`https://basescan.org/tx/${hash}`} target="_blank" rel="noreferrer">
          View on Basescan
        </a>
      </div>
    );
  }

  return (
    <div className="soft" style={{ padding: 14, borderRadius: 14, display: "grid", gap: 10, fontSize: 14 }}>
      <p style={{ margin: 0, color: "var(--g60)", fontSize: 13 }}>
        To cash out to your bank, send USDC to your exchange&apos;s USDC deposit address <b>on the Base network</b>, then withdraw there.
        Sending on the wrong network can lose the funds.
      </p>
      {review ? (
        <>
          <div className="rule">
            <span>Send</span>
            <span className="num">{usd(Number(review.raw) / 1e6)} USDC</span>
          </div>
          <div style={{ wordBreak: "break-all" }}>
            To <span className="num">{review.to}</span>
          </div>
          {review.contract && (
            <p className="err" style={{ margin: 0 }}>
              This address is a contract, not a regular wallet. Only send if you know it accepts USDC on Base.
            </p>
          )}
          <p style={{ margin: 0, fontSize: 13, color: "var(--g60)" }}>Check the address character by character. A transfer can&apos;t be undone.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setReview(undefined)} disabled={!!step}>
              Edit
            </button>
            <button className="btn btn-blue" style={{ flex: 2 }} onClick={send} disabled={!!step} aria-busy={Boolean(step) || undefined}>
              {step ?? "Send in wallet"}
            </button>
          </div>
        </>
      ) : (
        <>
          <label style={{ fontSize: 13, color: "var(--g60)" }}>
            To (Base address)
            <input className="input num" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} spellCheck={false} autoComplete="off" />
          </label>
          <label style={{ fontSize: 13, color: "var(--g60)" }}>
            Amount (USDC)
            <button className="linkish" style={{ marginLeft: 8 }} onClick={() => setAmt((Math.floor(balance * 1e6) / 1e6).toFixed(6))}>
              Max {usd(balance)}
            </button>
            <input className="input num" inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value)} />
          </label>
          <button className="btn btn-blue" onClick={check}>
            Review
          </button>
        </>
      )}
      {error && <p className="err" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
