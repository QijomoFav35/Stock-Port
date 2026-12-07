"use client";
/** Open a community, join one, or leave: one small onchain tx each, with the Builder Code. */
import { useEffect, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { base } from "viem/chains";
import { encodeFunctionData, zeroHash, type Hash, type Hex } from "viem";
import ConnectPrompt, { openConnect } from "@/components/ConnectPrompt";
import { withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { CREWS, crewId, crewPortsAbi, isSlug, toSlug } from "@/lib/crews";
import { BASKETS } from "@/lib/baskets";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";

type Mode = { kind: "create" } | { kind: "crew"; slug: string; basket: string };

function useCrewTx() {
  const { address } = useAccount();
  const { data: signer } = useWalletClient();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hash, setHash] = useState<Hash>();
  const send = async (data: Hex) => {
    setError(undefined);
    setHash(undefined);
    try {
      if (!CREWS) throw new Error("Communities aren't live yet.");
      if (!address) throw new Error("Connect your wallet to continue.");
      const walletClient = await resolveSigner(signer);
      if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });
      setStep("Confirm in your wallet");
      const h = await walletClient.sendTransaction({ account: address, chain: base, to: CREWS, data: withBuilderCode(data) });
      setStep("Waiting for Base confirmation");
      const r = await publicClient.waitForTransactionReceipt({ hash: h });
      if (r.status !== "success") throw new Error(`The transaction reverted (${h}).`);
      setHash(h);
      reportTxs([h]);
      return true;
    } catch (e) {
      if (!isUserRejection(e)) setError(shortError(e));
      return false;
    } finally {
      setStep(undefined);
    }
  };
  return { address, step, error, hash, send };
}

export default function CrewActions({ mode }: { mode: Mode }) {
  const tx = useCrewTx();
  const [mine, setMine] = useState<Hex>();
  const [tick, setTick] = useState(0);
  const [name, setName] = useState("");
  const [basket, setBasket] = useState(BASKETS[0].id);

  useEffect(() => {
    if (!tx.address || !CREWS) return setMine(undefined);
    publicClient
      .readContract({ address: CREWS, abi: crewPortsAbi, functionName: "crewOf", args: [tx.address] })
      .then((v) => setMine(v === zeroHash ? undefined : v))
      .catch(() => setMine(undefined));
  }, [tx.address, tick]);

  if (!CREWS) return <p className="muted" style={{ fontSize: 14 }}>Communities open as soon as the contract is live.</p>;
  if (!tx.address)
    return mode.kind === "create" ? (
      <button type="button" className="btn btn-blue" onClick={openConnect} style={{ alignSelf: "start" }}>
        Connect wallet to start
      </button>
    ) : (
      <ConnectPrompt />
    );

  const busy = !!tx.step;
  const done = tx.hash && (
    <p style={{ fontSize: 14 }}>
      Done.{" "}
      <a href={`https://basescan.org/tx/${tx.hash}`} target="_blank" rel="noreferrer">
        See it on Basescan
      </a>
    </p>
  );
  const err = tx.error && <p className="err" role="alert">{tx.error}</p>;

  if (mode.kind === "create") {
    const slug = toSlug(name);
    const ok = isSlug(slug);
    const go = async () => {
      if (!ok) return;
      const exists = await fetch(`/api/crews?slug=${slug}`)
        .then((r) => r.json())
        .then((j) => !!j.crew)
        .catch(() => false);
      if (exists) {
        window.location.href = `/communities/${slug}`;
        return;
      }
      if (await tx.send(encodeFunctionData({ abi: crewPortsAbi, functionName: "createCrew", args: [slug, basket] }))) {
        window.location.href = `/communities/${slug}`;
      }
    };
    return (
      <div style={{ display: "grid", gap: 10 }}>
        <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
          Your memecoin ticker or community name
          <input className="input" placeholder="e.g. brett" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="muted" style={{ fontSize: 13 }}>
          Link: <span className="num">stockport.pro/communities/{slug || "…"}</span>
          {name && !ok ? " · use 3 to 24 letters, numbers or dashes" : ""}
        </div>
        <label style={{ display: "grid", gap: 6, fontSize: 14 }}>
          The stock basket your community will hold
          <select className="input" value={basket} onChange={(e) => setBasket(e.target.value)}>
            {BASKETS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <button aria-busy={Boolean(busy) || undefined} className="btn btn-blue" style={{ height: 50 }} disabled={!ok || busy} onClick={go}>
          {tx.step ?? "Start the community"}
        </button>
        <p className="muted" style={{ fontSize: 12 }}>
          One small Base tx. You join your new community in the same step. If the name is taken, we take you to that community instead.
        </p>
        {err}
      </div>
    );
  }

  const id = crewId(mode.slug);
  const inThis = mine === id;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {inThis ? (
        <>
          <p style={{ fontSize: 15 }}>You&apos;re in this community.</p>
          <a className="btn btn-blue" style={{ height: 50, display: "flex", alignItems: "center", justifyContent: "center" }} href={`/baskets?basket=${mode.basket}`}>
            Buy the community basket from $1
          </a>
          <a className="btn btn-ghost" style={{ height: 50, display: "flex", alignItems: "center", justifyContent: "center" }} href="/borrow">
            Borrow against it and switch on Loan Guard
          </a>
          <button
            className="linkish"
            style={{ fontSize: 13 }}
            disabled={busy}
            onClick={async () => (await tx.send(encodeFunctionData({ abi: crewPortsAbi, functionName: "leave" }))) && setTick((t) => t + 1)}
          >
            {tx.step ?? "Leave this community"}
          </button>
        </>
      ) : (
        <>
          <button aria-busy={Boolean(busy) || undefined}
            className="btn btn-blue"
            style={{ height: 50 }}
            disabled={busy}
            onClick={async () => (await tx.send(encodeFunctionData({ abi: crewPortsAbi, functionName: "join", args: [id] }))) && setTick((t) => t + 1)}
          >
            {tx.step ?? (mine ? "Move to this community" : "Join this community")}
          </button>
          <p className="muted" style={{ fontSize: 12 }}>
            One small Base tx. You can be in one community at a time{mine ? ", so joining moves you out of your current one" : ""}.
          </p>
        </>
      )}
      {done}
      {err}
    </div>
  );
}
