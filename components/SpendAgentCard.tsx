"use client";
/**
 * Spend Agent: pay with your stocks without selling them.
 * Shows the exact rule set, current LTV, room left, each payment and the loan it was funded by, and what a
 * price drop would do. Sets rules, makes a test payment, and stops the agent.
 */
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { getAddress, isAddress, parseUnits, type Address } from "viem";
import { useAccount, useWalletClient } from "wagmi";
import ConnectPrompt from "@/components/ConnectPrompt";
import { useSpendAgent, type SpendExpect } from "@/hooks/useSpendAgent";
import { hf } from "@/lib/loanGuard";
import { SPEND_AGENT, SPEND_PRESETS, type SpendPreset } from "@/lib/spendAgent";
import { basescanAddress, basescanTx } from "@/lib/txGuard";
import Term from "@/components/Term";
import { usd, shortAddr as short } from "@/lib/format";

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="rule">
      <span>
        <Term label={k} />
      </span>
      <span className="num" style={{ textAlign: "right" }}>
        {v}
      </span>
    </div>
  );
}

export default function SpendAgentCard() {
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const s = useSpendAgent(walletClient, address);
  const st = s.status;
  const busy = s.busy === "confirming" || s.busy === "pending";

  const [preset, setPreset] = useState<string | undefined>("everyday");
  const [minHealth, setMinHealth] = useState("1.7");
  const [maxPerPay, setMaxPerPay] = useState("20");
  const [dailyCap, setDailyCap] = useState("50");
  const [allowance, setAllowance] = useState("200");
  const [allowanceTouched, setAllowanceTouched] = useState(false);
  const [agent, setAgent] = useState("");
  const [payees, setPayees] = useState("");
  const [payTo, setPayTo] = useState("");
  const [payAmt, setPayAmt] = useState("1");
  const [memo, setMemo] = useState("test payment");
  // Paid brief demo: an HTTP 402 resource that the agent pays for with this same Spend Agent payment.
  const [offer, setOffer] = useState<{ payTo: string; amountUsd: number; memo: string; description: string }>();
  const [brief, setBrief] = useState<{ headline: string; stocks: { symbol: string; gapPct: number }[] }>();
  const [briefErr, setBriefErr] = useState<string>();
  const askBrief = async () => {
    setBriefErr(undefined);
    setBrief(undefined);
    const r = await fetch("/api/brief").catch(() => undefined);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.status !== 402 || !j.payTo) return setBriefErr(j.message ?? "The paid brief isn't available right now.");
    setOffer({ payTo: j.payTo, amountUsd: j.amountUsd, memo: j.memo, description: j.description });
    setPayTo(j.payTo);
    setPayAmt(String(j.amountUsd));
    setMemo(j.memo);
  };

  // Load saved rules into the form once.
  useEffect(() => {
    if (!offer || s.busy !== "success" || !s.hashes[0]) return;
    const hash = s.hashes[0];
    let live = true;
    (async () => {
      for (let i = 0; i < 4 && live; i++) {
        const r = await fetch("/api/brief", { headers: { "x-payment": hash } }).catch(() => undefined);
        const j = r ? await r.json().catch(() => ({})) : {};
        if (r?.ok) {
          setBrief(j);
          setOffer(undefined);
          return;
        }
        if (i === 3) setBriefErr(j.message ?? "Couldn't redeem the payment.");
        await new Promise((res) => setTimeout(res, 3000));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.busy, s.hashes]);
  useEffect(() => {
    if (!st?.rules) return;
    setPreset(undefined);
    setMinHealth(String(st.rules.minHealth));
    setMaxPerPay(String(st.rules.maxPerPayUsd));
    setDailyCap(String(st.rules.dailyCapUsd));
    setAllowance(String(Math.max(st.allowanceUsd, st.rules.maxPerPayUsd)));
    setAllowanceTouched(false);
    setAgent(st.rules.agent ?? "");
    setPayees(st.rules.payees.join(", "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.wallet, !!st?.rules]);

  const pick = (p: SpendPreset) => {
    setPreset(p.id);
    setMinHealth(String(p.minHealth));
    setMaxPerPay(String(p.maxPerPay));
    setDailyCap(String(p.dailyCap));
    setAllowance(String(p.allowance));
    setAllowanceTouched(true);
  };

  if (!s.deployed) {
    return (
      <div className="card pad">
        <p className="muted" style={{ margin: 0 }}>Launching soon. The contract is being deployed on Base.</p>
      </div>
    );
  }
  if (!address) {
    return (
      <div className="card pad" style={{ display: "grid", gap: 16 }}>
        <div className="presets" role="radiogroup" aria-label="Spend Agent presets">
          {SPEND_PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className={`preset${preset === p.id ? " on" : ""}`} onClick={() => pick(p)}>
              <span className="preset-name">{p.name}</span>
              <span className="preset-body">
                ${p.maxPerPay}/pay · ${p.dailyCap}/day · HF ≥ {p.minHealth.toFixed(2)}
              </span>
            </button>
          ))}
        </div>
        <div className="soft" style={{ padding: 14, display: "grid", gap: 8, fontSize: 14 }}>
          <Row k="Min health floor" v={`${Number(minHealth || 1.7).toFixed(2)} (1.50 min when market closed)`} />
          <Row k="Max per payment / daily" v={`$${maxPerPay} / $${dailyCap} USDC`} />
          <Row k="Loan Guard lock" v="Always ≥ trigger + 0.05" />
        </div>
        <ConnectPrompt text="Connect your wallet to set these limits." />
      </div>
    );
  }

  if (s.loadError) return <p className="err" role="alert">Couldn&apos;t read the Spend Agent: {s.loadError}</p>;
  if (!st) return <div className="card pad muted">Reading your loan and rules…</div>;

  const agentOk = agent.trim() === "" || isAddress(agent.trim());
  const payeeList = payees.split(",").map((x) => x.trim()).filter(Boolean);
  const payeesOk = payeeList.every((p) => isAddress(p));
  const mh = Number(minHealth);
  const money = (x: string) => /^\d+(\.\d{1,6})?$/.test(x.trim()) && Number(x) > 0 && Number(x) <= 1000;
  const formOk =
    agentOk && payeesOk && mh >= 1.3 && mh <= 10 && money(maxPerPay) && money(dailyCap) && money(allowance) && Number(dailyCap) >= Number(maxPerPay) && Number(allowance) >= Number(maxPerPay);
  const takerOn = st.ready.takerActive && st.ready.takerRegistered;
  const noCollateral = st.collateralUsd <= 0;
  const youAreAgent = st.rules?.agent && address && st.rules.agent.toLowerCase() === address.toLowerCase();

  // Aave's limit is only re-sent the first time, or when the user changed it (so saving rules doesn't refill it).
  const sendAllowance = !st.rules || !st.ready.userApproved || allowanceTouched;
  const setup = (on: boolean) => {
    const agentAddr = getAddress(agent.trim() || address);
    const q: Record<string, string> = {
      action: "setup",
      agent: agentAddr,
      minHealth: String(mh),
      maxPerPay: maxPerPay.trim(),
      dailyCap: dailyCap.trim(),
      payees: payeeList.join(","),
      on: on ? "1" : "0",
    };
    if (sendAllowance) q.allowance = allowance.trim();
    const expect: SpendExpect = {
      kind: "setup",
      agent: agentAddr,
      on,
      minHealth: hf(mh),
      maxPerPay: parseUnits(maxPerPay.trim(), 6),
      dailyCap: parseUnits(dailyCap.trim(), 6),
      allowance: sendAllowance ? parseUnits(allowance.trim(), 6) : undefined,
      payees: payeeList.map((a) => getAddress(a)).filter((a) => a.toLowerCase() !== address.toLowerCase()),
    };
    return s.run(new URLSearchParams(q).toString(), expect);
  };
  const stopAll = (revokeTaker: boolean) =>
    s.run(new URLSearchParams({ action: "stop", ...(revokeTaker ? { revokeTaker: "1" } : {}) }).toString(), { kind: "stop", revokeTaker });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* 1. The live picture */}
      <div className="card pad">
        <div className="eyebrow">Right now</div>
        <div className="soft" style={{ padding: 18, borderRadius: 18, marginTop: 12, display: "grid", gap: 8, fontSize: 14 }}>
          <Row k="Status" v={!takerOn ? "Not available yet" : !st.rules ? "Off" : st.rules.on ? "On" : "Paused"} />
          <Row k="Collateral" v={usd(st.collateralUsd)} />
          <Row k="You owe" v={usd(st.debtUsd)} />
          <Row k="Loan to value" v={st.ltvPct === null ? "n/a" : `${st.ltvPct.toFixed(1)}% of ${st.maxLtvPct?.toFixed(0)}% max`} />
          <Row k="Health" v={st.health === null ? "No loan yet" : st.health.toFixed(2)} />
          <Row k="Health floor now" v={`${st.floorNow.toFixed(2)}${st.marketClosed ? " (market closed, stricter)" : ""}`} />
          <Row k="Room to borrow before the floor" v={usd(st.healthRoomUsd)} />
          <Row k="Agent can still spend today" v={usd(st.roomTodayUsd)} />
          <Row k="Borrow limit left" v={usd(st.allowanceUsd)} />
          <Row k="Loan Guard" v={st.guardArmed ? "Armed" : <Link href="/borrow">Not armed, turn it on</Link>} />
        </div>
        {noCollateral && (
          <p className="muted" style={{ fontSize: 14, marginTop: 12 }}>
            No stocks deposited yet. <Link href="/borrow">Deposit stocks on Borrow</Link> first.
          </p>
        )}
      </div>

      {/* 2. What a price drop does */}
      {st.dropTest.length > 0 && (
        <div className="card pad">
          <div className="eyebrow">If stocks fall</div>
          <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
            {st.dropTest.map((d) => (
              <div key={d.dropPct} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, fontSize: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <span className="num disp" style={{ fontSize: 18 }}>
                    −{d.dropPct}%
                  </span>
                  <span className="num">Health {d.health.toFixed(2)}</span>
                </div>
                <div className="muted" style={{ marginTop: 4 }}>
                  {d.liquidated ? "Liquidation range. " : ""}
                  Spending: {d.spending === "paused" ? "paused, every payment is refused under your floor" : "still allowed"}. Loan Guard: {d.guard}.
                </div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12, color: "var(--g60)", marginTop: 12 }}>
            The agent never sells to fix this. It simply stops borrowing, and Loan Guard repays from your own reserve.
          </p>
        </div>
      )}

      {/* 3. Rules */}
      <div className="card pad">
        <div className="eyebrow">Your rules</div>
        {!takerOn ? (
          <p className="err" role="alert" style={{ marginTop: 12 }}>
            Agent borrowing isn&apos;t switched on for this market yet. Your stocks are untouched.
          </p>
        ) : (
          <>
            <div className="presets" role="radiogroup" aria-label="Spend Agent rules">
              {SPEND_PRESETS.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className={`preset${preset === p.id ? " on" : ""}`} disabled={busy} onClick={() => pick(p)}>
                  <span className="preset-name">{p.name}</span>
                  <span className="preset-body">
                    Up to ${p.maxPerPay} a payment, ${p.dailyCap} per UTC day, ${p.allowance} in total. Health stays at or above {p.minHealth.toFixed(2)}.
                  </span>
                </button>
              ))}
            </div>
            <div className="grid-3" style={{ marginTop: 12 }}>
              <label className="field">
                Lowest health
                <input className="input num" inputMode="decimal" value={minHealth} onChange={(e) => {
                  setMinHealth(e.target.value);
                  setPreset(undefined);
                }} disabled={busy} />
              </label>
              <label className="field">
                Max per payment ($)
                <input className="input num" inputMode="decimal" value={maxPerPay} onChange={(e) => {
                  setMaxPerPay(e.target.value);
                  setPreset(undefined);
                }} disabled={busy} />
              </label>
              <label className="field">
                Daily limit, per UTC day ($)
                <input className="input num" inputMode="decimal" value={dailyCap} onChange={(e) => {
                  setDailyCap(e.target.value);
                  setPreset(undefined);
                }} disabled={busy} />
              </label>
            </div>
            <label className="field" style={{ display: "block", marginTop: 12 }}>
              Total borrow limit ($)
              <input className="input num" inputMode="decimal" value={allowance} onChange={(e) => {
                  setAllowance(e.target.value);
                  setAllowanceTouched(true);
                  setPreset(undefined);
                }} disabled={busy} />
            </label>
            <label className="field" style={{ display: "block", marginTop: 12 }}>
              Agent address (who may pay for you). Leave empty to use this wallet, for example from Bankr.
              <input className="input num" placeholder={address} value={agent} onChange={(e) => setAgent(e.target.value)} disabled={busy} />
            </label>
            <label className="field" style={{ display: "block", marginTop: 12 }}>
              Approved payees, separated by commas. Your own wallet is always allowed.
              <input className="input num" placeholder="0x…, 0x…" value={payees} onChange={(e) => setPayees(e.target.value)} disabled={busy} />
            </label>
            {!formOk && <p className="err" role="alert">Lowest health 1.30 to 10, daily and total limits at least the max per payment, and valid 0x addresses.</p>}
            <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
              <button aria-busy={Boolean(busy) || undefined}
                className="btn btn-blue"
                style={{ width: "100%", minHeight: 54, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                disabled={!formOk || busy || noCollateral}
                onClick={() => setup(st.rules ? st.rules.on : true)}
              >
                {busy ? s.step ?? "Working…" : !st.rules ? "Switch on Spend Agent" : st.rules.on ? "Save rules" : "Save rules (stays paused)"}
              </button>
              {st.rules && !st.rules.on && (
                <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={!formOk || busy || noCollateral} onClick={() => setup(true)}>
                  Switch the agent back on
                </button>
              )}
              {st.rules && (st.rules.on || st.allowanceUsd > 0) && (
                <button aria-busy={Boolean(busy) || undefined} className="btn btn-ghost" disabled={busy} onClick={() => stopAll(false)}>
                  Stop the agent and set its limit to $0
                </button>
              )}
              {st.ready.userApproved && (
                <button type="button" className="linkish" style={{ fontSize: 13 }} disabled={busy} onClick={() => stopAll(true)}>
                  Stop everything and revoke its permission
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* 4. Test payment, only when this wallet is its own agent */}
      {st.rules?.on && youAreAgent && (
        <div className="card pad">
          <div className="eyebrow">Make a payment</div>
          <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
            This is exactly what your agent does: borrow the amount against your stocks and pay it, in one transaction.
          </p>
          <div className="soft" style={{ padding: 14, borderRadius: 14, marginTop: 10, fontSize: 14 }}>
            <b>Try a paid API.</b> The Monday gap brief answers <span className="num">402 Payment Required</span>. Your agent pays it from
            this loan, then gets the data.{" "}
            <button type="button" className="linkish" disabled={busy} onClick={askBrief}>
              Get the brief
            </button>
            {offer && (
              <p style={{ margin: "8px 0 0" }}>
                Price {usd(offer.amountUsd)} to <span className="mono">{short(offer.payTo)}</span>. The form below is filled in. Add this payee to your approved list first if it isn&apos;t there.
              </p>
            )}
            {brief && (
              <div style={{ marginTop: 8 }}>
                <b>{brief.headline}</b>
                <div className="num" style={{ fontSize: 13, marginTop: 4 }}>
                  {brief.stocks.slice(0, 6).map((x) => `${x.symbol} ${x.gapPct > 0 ? "+" : ""}${x.gapPct}%`).join(" · ")}
                </div>
              </div>
            )}
            {briefErr && <p className="err" role="alert" style={{ margin: "8px 0 0" }}>{briefErr}</p>}
          </div>
          <div className="grid-3" style={{ marginTop: 10 }}>
            <label className="field">
              Pay to
              <input className="input num" placeholder={address} value={payTo} onChange={(e) => setPayTo(e.target.value)} disabled={busy} />
            </label>
            <label className="field">
              Amount ($)
              <input className="input num" inputMode="decimal" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} disabled={busy} />
            </label>
            <label className="field">
              What for
              <input className="input" maxLength={31} value={memo} onChange={(e) => setMemo(e.target.value)} disabled={busy} />
            </label>
          </div>
          <button aria-busy={Boolean(busy) || undefined}
            className="btn btn-blue"
            style={{ width: "100%", height: 50, marginTop: 12 }}
            disabled={busy || !(payTo.trim() === "" || isAddress(payTo.trim())) || !money(payAmt)}
            onClick={() => {
              if (!money(payAmt)) return;
              const payee = getAddress((payTo.trim() || address) as Address);
              s.run(new URLSearchParams({ action: "pay", agent: address, payee, usdc: payAmt.trim(), memo }).toString(), {
                kind: "pay",
                payee,
                amount: parseUnits(payAmt.trim(), 6),
              });
            }}
          >
            {busy ? s.step ?? "Working…" : `Borrow and pay ${payAmt ? "$" + payAmt : ""}`}
          </button>
        </div>
      )}

      {s.busy === "success" && (
        <div style={{ fontSize: 14 }}>
          Done.{" "}
          {s.hashes.map((h) => (
            <a key={h} href={basescanTx(h)} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>
              View tx
            </a>
          ))}
        </div>
      )}
      {s.error && <p className="err" role="alert">{s.error}</p>}

      {/* 5. Payments */}
      <div className="card pad">
        <div className="eyebrow">Payments and the loans that funded them</div>
        {st.payments.length === 0 ? (
          <p className="muted" style={{ fontSize: 14, marginTop: 10 }}>{st.paymentsNote ?? "No payments yet."}</p>
        ) : (
          <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
            {st.payments.map((p) => (
              <div key={p.tx} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, fontSize: 14, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div className="num" style={{ fontWeight: 600 }}>
                    {usd(p.amountUsd)} to {short(p.payee)}
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {p.memo || "payment"} · borrowed against your stocks · health {p.healthBefore === null ? "no loan" : p.healthBefore.toFixed(2)} → {p.healthAfter.toFixed(2)}
                  </div>
                </div>
                <a href={basescanTx(p.tx)} target="_blank" rel="noreferrer" style={{ fontSize: 13 }}>
                  View tx
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      <p style={{ fontSize: 12, color: "var(--g60)" }}>
        It can only borrow USDC and pay you or your approved payees. Never sign a withdraw permit you didn&apos;t ask for.
        {SPEND_AGENT && (
          <>
            {" "}
            <a href={basescanAddress(SPEND_AGENT)} target="_blank" rel="noreferrer">
              View the Spend Agent on Basescan
            </a>
            .
          </>
        )}{" "}
        Borrowing costs interest.
      </p>
    </div>
  );
}
