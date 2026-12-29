"use client";
/**
 * A community's stock vault: coin fees come in, pay down the loan, then buy the basket on Aave.
 * Anyone can press Invest. The community creator controls it from their wallet (starter limits) until they upgrade it to
 * the community Safe; after that we hand the Safe the call to paste into its Transaction Builder.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import AmountInput from "@/components/AmountInput";
import { gasFor } from "@/lib/gas";
import { useAccount, useWalletClient } from "wagmi";
import { base } from "viem/chains";
import { encodeFunctionData, formatUnits, getAddress, isAddress, parseUnits, zeroAddress, type Address, type Hash, type Hex } from "viem";
import ConnectPrompt from "@/components/ConnectPrompt";
import { withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { isUserRejection, shortError } from "@/lib/walletCaps";
import { waitMined } from "@/lib/waitMined";
import { reserveById } from "@/lib/aave";
import { CLANKER_FEE_LOCKER, VAULT_FACTORY, WETH_BASE, vaultFactoryAbi, vaultAbi, feedAbi, safeAbi, treasuryLegs } from "@/lib/crewVault";
import Term from "@/components/Term";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";
import { requireOpenRegion } from "@/lib/region";
import Success from "@/components/Success";

type State = {
  treasury: Address;
  controller: Address;
  isSafe: boolean;
  legs: { symbol: string; amount: number; usd: number }[];
  debt: number;
  health: number;
  floor: number;
  idleUsdc: number;
  idleWeth: number;
};

const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

export default function CrewVault({ crewId, basketId, creator }: { crewId: Hex; basketId: string; creator: Address }) {
  const { address } = useAccount();
  const { data: signer } = useWalletClient();
  const [state, setState] = useState<State | null>();
  const [tick, setTick] = useState(0);
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [hash, setHash] = useState<Hash>();
  const [said, setSaid] = useState("");
  const [loadErr, setLoadErr] = useState(false);

  useEffect(() => {
    if (!VAULT_FACTORY) return;
    let live = true;
    setLoadErr(false);
    // A slow or failing RPC used to leave "Reading the vault…" up forever: give up after 20 seconds.
    const timer = setTimeout(() => live && setLoadErr(true), 20_000);
    (async () => {
      const t = await publicClient.readContract({ address: VAULT_FACTORY!, abi: vaultFactoryAbi, functionName: "vaultOf", args: [crewId] });
      if (t === zeroAddress) return live && setState(null);
      const [controller, isSafe, legs, pos, floor] = await Promise.all([
        publicClient.readContract({ address: t, abi: vaultAbi, functionName: "controller" }),
        publicClient.readContract({ address: t, abi: vaultAbi, functionName: "isSafe" }),
        publicClient.readContract({ address: t, abi: vaultAbi, functionName: "basket" }),
        publicClient.readContract({ address: t, abi: vaultAbi, functionName: "position" }),
        publicClient.readContract({ address: t, abi: vaultAbi, functionName: "healthFloor" }),
      ]);
      const prices = await Promise.all(
        legs.map((l) => publicClient.readContract({ address: l.feed, abi: feedAbi, functionName: "latestRoundData" }).then((r) => Number(r[1]) / 10 ** l.feedDecimals).catch(() => 0)),
      );
      if (!live) return;
      setState({
        treasury: t,
        controller,
        isSafe,
        legs: legs.map((l, i) => {
          const amount = Number(formatUnits(pos[0][i] ?? 0n, l.decimals));
          return { symbol: reserveById(BigInt(l.reserveId))?.symbol ?? l.token.slice(0, 8), amount, usd: amount * prices[i] };
        }),
        debt: Number(formatUnits(pos[1], 6)),
        health: pos[2] > 10n ** 30n ? Infinity : Number(formatUnits(pos[2], 18)),
        floor: Number(formatUnits(floor, 18)),
        idleUsdc: Number(formatUnits(pos[3], 6)),
        idleWeth: Number(formatUnits(pos[4], 18)),
      });
    })()
      .then(() => clearTimeout(timer))
      .catch(() => {
        clearTimeout(timer);
        if (live) setLoadErr(true);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [crewId, tick]);

  const send = useCallback(
    async (to: Address, data: Hex, title: string, trades = true) => {
      setError(undefined);
      setHash(undefined);
      try {
        if (!address) throw new Error("Connect your wallet to continue.");
        const walletClient = await resolveSigner(signer);
        if ((await walletClient.getChainId()) !== base.id) await walletClient.switchChain({ id: base.id });
        if (trades) await requireOpenRegion("Communities are");
        setSaid(title);
        setStep("Confirm in your wallet");
        const h = await walletClient.sendTransaction({ account: address, chain: base, ...(await gasFor(address, { to, data })), to, data: withBuilderCode(data) });
        setStep("Waiting for Base confirmation");
        const r = await waitMined(h);
        if (r.status !== "success") throw new Error(`The transaction reverted (${h}).`);
        setHash(r.transactionHash);
        reportTxs([r.transactionHash]);
        setTick((x) => x + 1);
      } catch (e) {
        if (!isUserRejection(e)) setError(shortError(e));
      } finally {
        setStep(undefined);
      }
    },
    [signer, address],
  );

  if (!VAULT_FACTORY) return <p className="muted" style={{ fontSize: 14 }}>Community vaults open as soon as the vault contract is live.</p>;
  if (state === undefined && loadErr) {
    return (
      <p className="err" role="alert" style={{ fontSize: 14 }}>
        Couldn&apos;t read the vault from Base right now.{" "}
        <button className="linkish" onClick={() => setTick((x) => x + 1)}>
          Try again
        </button>
      </p>
    );
  }
  if (state === undefined) return <p className="muted" style={{ fontSize: 14 }}>Reading the vault…</p>;

  const status = (
    <>
      {step && <p className="muted" role="status" style={{ fontSize: 14 }}>{step}…</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {hash && (
        <Success kind="crew" title={said} />
      )}
    </>
  );

  if (state === null) return <OpenTreasury crewId={crewId} basketId={basketId} creator={creator} address={address} busy={!!step} send={send} status={status} />;

  const value = state.legs.reduce((s, l) => s + l.usd, 0);
  const canInvest = state.idleUsdc >= 5 || (state.debt > 0 && state.idleUsdc > 0);
  return (
    <div style={{ display: "grid", gap: 16, minWidth: 0 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
        {(
          [
            ["Basket", usd(value)],
            ["Loan", usd(state.debt)],
            ["Health", state.health === Infinity ? "No loan" : state.health.toFixed(2)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="soft" style={{ padding: "10px 12px", borderRadius: 14, minWidth: 0 }}>
            <div className="muted" style={{ fontSize: 12 }}>
              <Term label={k} />
            </div>
            <div className="num" style={{ fontSize: "clamp(16px, 4.6vw, 22px)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {v}
            </div>
          </div>
        ))}
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        {state.legs.map((l) => `${l.symbol} ${l.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })}`).join(" · ")}
      </div>
      <div style={{ fontSize: 14 }}>
        Fees waiting: <b className="num">{usd(state.idleUsdc)}</b> USDC
        {state.idleWeth > 0 && (
          <>
            {" "}
            and <b className="num">{state.idleWeth.toFixed(5)}</b> WETH
          </>
        )}
      </div>
      {!address ? (
        <ConnectPrompt />
      ) : (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button aria-busy={Boolean(!!step) || undefined}
            className="btn btn-blue"
            style={{ flex: "1 1 160px" }}
            disabled={!!step || !canInvest}
            onClick={() => send(state.treasury, encodeFunctionData({ abi: vaultAbi, functionName: "invest" }), state.debt > 0 ? "Fees repaid and invested" : "Fees invested")}
          >
            {state.debt > 0 ? "Repay and invest fees" : "Invest fees"}
          </button>
          {state.idleWeth > 0 && (
            <button aria-busy={Boolean(!!step) || undefined}
              className="btn btn-ghost"
              style={{ flex: "1 1 160px" }}
              disabled={!!step}
              onClick={() => send(state.treasury, encodeFunctionData({ abi: vaultAbi, functionName: "harvestWeth" }), "WETH fees swapped to USDC")}
            >
              Swap WETH fees to USDC
            </button>
          )}
          {CLANKER_FEE_LOCKER && (
            <button aria-busy={Boolean(!!step) || undefined}
              className="btn btn-ghost"
              style={{ flex: "1 1 160px" }}
              disabled={!!step}
              onClick={() => send(state.treasury, encodeFunctionData({ abi: vaultAbi, functionName: "claimFees", args: [CLANKER_FEE_LOCKER!, WETH_BASE] }), "Clanker fees claimed", false)}
            >
              Claim Clanker fees
            </button>
          )}
        </div>
      )}
      {status}
      <FeeAddress treasury={state.treasury} />
      {state.isSafe ? (
        <SafeBorrow treasury={state.treasury} safe={state.controller} floor={state.floor} />
      ) : (
        <StarterControls
          treasury={state.treasury}
          controller={state.controller}
          floor={state.floor}
          address={address}
          busy={!!step}
          send={send}
        />
      )}
    </div>
  );
}

function FeeAddress({ treasury }: { treasury: Address }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="soft" style={{ padding: 14, borderRadius: 14, minWidth: 0 }}>
      <div className="muted" style={{ fontSize: 12 }}>Fee address</div>
      <div className="num" style={{ fontSize: 13, overflowWrap: "anywhere", marginTop: 4 }}>
        {treasury}
      </div>
      <p className="muted" style={{ fontSize: 13, margin: "8px 0 10px" }}>
        Set this as your coin&apos;s fee or reward recipient on Clanker, Bankr or Zora. USDC and WETH fees land here.
      </p>
      <button
        className="btn btn-ghost"
        style={{ height: 40 }}
        onClick={() => {
          navigator.clipboard?.writeText(treasury).then(() => setCopied(true), () => undefined);
        }}
      >
        {copied ? "Copied" : "Copy address"}
      </button>
    </div>
  );
}

/** Starter mode: the community creator borrows straight from their wallet, and can hand control to a Safe for good. */
function StarterControls({
  treasury,
  controller,
  floor,
  address,
  busy,
  send,
}: {
  treasury: Address;
  controller: Address;
  floor: number;
  address: Address | undefined;
  busy: boolean;
  send: (to: Address, data: Hex, title: string, trades?: boolean) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [safe, setSafe] = useState("");
  const [check, setCheck] = useState<string>();
  const mine = !!address && getAddress(address) === getAddress(controller);

  useEffect(() => {
    setCheck(undefined);
    if (!isAddress(safe)) return;
    let live = true;
    Promise.all([
      publicClient.readContract({ address: getAddress(safe), abi: safeAbi, functionName: "getThreshold" }),
      publicClient.readContract({ address: getAddress(safe), abi: safeAbi, functionName: "getOwners" }),
    ])
      // A 1-signer Safe is still one wallet in control: only Safes that need 2 or more signers are offered.
      .then(([t, o]) => live && setCheck(t >= 2n ? `${t} of ${o.length} Safe on Base` : `needs 2 or more signers (this one is ${t} of ${o.length})`))
      .catch(() => live && setCheck("not a Safe on Base"));
    return () => {
      live = false;
    };
  }, [safe]);

  if (!mine)
    return (
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Starter vault: one wallet, the community creator&apos;s, controls it. It can borrow up to $1,000 against the basket and
        can withdraw the basket&apos;s stocks. Control moves to a multi-signer Safe when the creator upgrades.
      </p>
    );

  let amt = 0n;
  try {
    amt = Number(amount) > 0 ? parseUnits(amount, 6) : 0n;
  } catch {
    amt = 0n;
  }
  return (
    <details className="soft" style={{ padding: "0 14px", borderRadius: 14 }}>
      <summary style={{ cursor: "pointer", padding: "12px 0", fontWeight: 600, fontSize: 14 }}>Borrow USDC for the community</summary>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Starter vault: your wallet alone controls it, so members have to trust you. Borrowing is capped at $1,000 and health stays
        at {floor.toFixed(2)} or more. Upgrade to a Safe with 2 or more signers to lift the cap and share control.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <AmountInput aria-label="USDC amount" className="input" style={{ flex: "1 1 140px" }} placeholder="USDC amount" value={amount} onValue={setAmount} />
        <button
          aria-busy={busy || undefined}
          className="btn btn-blue"
          style={{ flex: "1 1 140px" }}
          disabled={busy || amt === 0n}
          onClick={() => send(treasury, encodeFunctionData({ abi: vaultAbi, functionName: "borrow", args: [amt, address!] }), "USDC borrowed")}
        >
          Borrow
        </button>
      </div>
      <div style={{ display: "grid", gap: 8, margin: "16px 0 12px" }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>Upgrade to a Safe</div>
        <input aria-label="Community Safe address (0x…)" className="input" placeholder="Community Safe address (0x…)" value={safe} onChange={(e) => setSafe(e.target.value.trim())} />
        {check && <p className={check.startsWith("not") || check.startsWith("needs") ? "err" : "muted"} style={{ fontSize: 13, margin: 0 }}>{check}</p>}
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>
          One way: the Safe takes over for good. No Safe yet? Create one at{" "}
          <a href="https://app.safe.global/new-safe/create?chain=base" target="_blank" rel="noreferrer">app.safe.global</a>.
        </p>
        <button
          aria-busy={busy || undefined}
          className="btn btn-ghost"
          disabled={busy || !check || check.startsWith("not") || check.startsWith("needs")}
          onClick={() => send(treasury, encodeFunctionData({ abi: vaultAbi, functionName: "upgradeToSafe", args: [getAddress(safe)] }), "The Safe is in control", false)}
        >
          Hand control to the Safe
        </button>
      </div>
    </details>
  );
}

function SafeBorrow({ treasury, safe, floor }: { treasury: Address; safe: Address; floor: number }) {
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [copied, setCopied] = useState(false);
  let data: Hex | undefined;
  try {
    if (Number(amount) > 0 && isAddress(to)) data = encodeFunctionData({ abi: vaultAbi, functionName: "borrow", args: [parseUnits(amount, 6), getAddress(to)] });
  } catch {
    data = undefined;
  }
  return (
    <details className="soft" style={{ padding: "0 14px", borderRadius: 14 }}>
      <summary style={{ cursor: "pointer", padding: "12px 0", fontWeight: 600, fontSize: 14 }}>Borrow USDC from the community Safe</summary>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Only the community Safe can borrow. The contract refuses any loan that would push health under {floor.toFixed(2)}. Fill this in, then paste the
        call into the Safe Transaction Builder and collect the signatures.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <AmountInput aria-label="USDC amount" className="input" placeholder="USDC amount" value={amount} onValue={setAmount} />
        <input aria-label="Send to (0x…)" className="input" placeholder="Send to (0x…)" value={to} onChange={(e) => setTo(e.target.value.trim())} />
      </div>
      {data && (
        <div style={{ fontSize: 13, margin: "10px 0", display: "grid", gap: 6, minWidth: 0 }}>
          <div>
            To: <span className="num" style={{ overflowWrap: "anywhere" }}>{treasury}</span>
          </div>
          <div>Value: 0</div>
          <div className="num" style={{ overflowWrap: "anywhere" }}>Data: {data}</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn btn-ghost" style={{ height: 40 }} onClick={() => navigator.clipboard?.writeText(data!).then(() => setCopied(true), () => undefined)}>
              {copied ? "Copied" : "Copy data"}
            </button>
            <a className="btn btn-blue" style={{ height: 40 }} href={`https://app.safe.global/apps/open?safe=base:${safe}&appUrl=https%3A%2F%2Fapps-portal.safe.global%2Ftx-builder`} target="_blank" rel="noreferrer">
              Open the Safe
            </a>
          </div>
        </div>
      )}
      <div style={{ height: 12 }} />
    </details>
  );
}

function OpenTreasury({
  crewId,
  basketId,
  creator,
  address,
  busy,
  send,
  status,
}: {
  crewId: Hex;
  basketId: string;
  creator: Address;
  address: Address | undefined;
  busy: boolean;
  send: (to: Address, data: Hex, title: string, trades?: boolean) => Promise<void>;
  status: ReactNode;
}) {
  const { legs, fallback } = treasuryLegs(basketId);

  const plan = (
    <ul style={{ fontSize: 14, paddingLeft: 18, margin: "0 0 12px", display: "grid", gap: 6 }}>
      <li>Your coin&apos;s fees flow to one address.</li>
      <li>Anyone presses Invest: fees pay down the community loan first, then buy {legs.map((l) => `${l.symbol} ${+(l.weightBps / 100).toFixed(1)}%`).join(", ")}, which keeps earning.</li>
      <li>The community can borrow USDC against it instead of selling, with a health floor the contract enforces. Starts with your wallet in control, upgrade to a Safe any time.</li>
    </ul>
  );

  if (!address) return (
    <>
      {plan}
      <ConnectPrompt />
    </>
  );
  if (getAddress(address) !== getAddress(creator))
    return (
      <>
        {plan}
        <p className="muted" style={{ fontSize: 14 }}>The person who started this community can open its vault.</p>
      </>
    );

  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      {plan}
      {fallback && <p className="muted" style={{ fontSize: 13 }}>This community&apos;s basket can&apos;t back a loan yet, so the vault holds Big 7.</p>}
      <button aria-busy={Boolean(busy) || undefined}
        className="btn btn-blue"
        disabled={busy}
        onClick={() =>
          send(
            VAULT_FACTORY!,
            encodeFunctionData({
              abi: vaultFactoryAbi,
              functionName: "create",
              args: [crewId, legs.map((l) => l.token), legs.map((l) => l.weightBps)],
            }),
            "Community vault opened",
          )
        }
      >
        Open the community vault
      </button>
      {status}
    </div>
  );
}
