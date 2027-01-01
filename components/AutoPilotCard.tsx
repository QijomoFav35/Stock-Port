"use client";
import { useEffect, useMemo, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import { erc20Abi, formatUnits, parseUnits, type Address } from "viem";
import AmountInput from "@/components/AmountInput";
import { Bone, BoneBox } from "@/components/Skeleton";
import ConnectPrompt from "@/components/ConnectPrompt";
import { publicClient } from "@/lib/publicClient";
import { marketClosed } from "@/lib/marketClock";
import { DEFAULT_RULES, decide, type AutoDecision, type AutoRules } from "@/lib/autopilot";
import { AP_MAX_SLIPPAGE_PCT, AP_MIN_DEPOSIT_USDC, AUTOPILOT, rulesFromPilot } from "@/lib/autopilotContract";
import { useAutoPilot } from "@/hooks/useAutoPilot";
import { basescanAddress, basescanTx } from "@/lib/txGuard";
import { USDC_BASE } from "@/lib/constants";
import type { Basket } from "@/lib/baskets";
import type { BasketRow, Leaderboard } from "@/lib/leaderboard";
import type { StockInfo } from "@/components/BasketDesk";
import Term from "@/components/Term";
import { usd } from "@/lib/format";
import Success from "@/components/Success";
import { useTr } from "@/components/LangProvider";

const RULES_KEY = (a: string) => `sp_autopilot_rules_${a.toLowerCase()}`;
const LAST_KEY = (a: string) => `sp_autopilot_last_${a.toLowerCase()}`;
const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? ({ ...fallback, ...JSON.parse(v) } as T) : fallback;
  } catch {
    return fallback;
  }
};
const sameRules = (a: AutoRules, b: AutoRules) =>
  a.autoRotate === b.autoRotate &&
  a.cutLosers === b.cutLosers &&
  a.weekendPause === b.weekendPause &&
  Math.abs(a.minEdgePct - b.minEdgePct) < 0.005 &&
  Math.abs(Math.abs(a.cutAtPct) - Math.abs(b.cutAtPct)) < 0.005 &&
  Math.max(1, Math.round(a.cadenceDays)) === Math.round(b.cadenceDays);

type AgentLine = { at: number; action: string; text: string; tx: string | null; error: string | null };
type AgentState = { live: boolean; agent: Address | null; users?: number; rebalances?: number; entries?: AgentLine[] };

/** Program your bag: set rules, then approve each move yourself (Tap) or let the agent trade inside them (Auto). */
export default function AutoPilotCard({
  baskets,
  stocks,
  geoBlocked,
  onApprove,
}: {
  baskets: Basket[];
  stocks: Record<string, StockInfo>;
  geoBlocked: boolean;
  onApprove: (from: string, to: string) => void;
}) {
  const tr = useTr();
  const { address } = useAccount();
  const { data: walletClient } = useWalletClient();
  const ap = useAutoPilot(walletClient, address);
  const [mode, setMode] = useState<"tap" | "auto">("tap");
  const [rules, setRules] = useState<AutoRules>(DEFAULT_RULES);
  const [slippage, setSlippage] = useState("1");
  const [deposit, setDeposit] = useState("");
  const [board, setBoard] = useState<BasketRow[]>([]);
  const [held, setHeld] = useState<Record<string, number>>({});
  const [lastAt, setLastAt] = useState<number>();
  const [now, setNow] = useState(0);
  const [log, setLog] = useState<{ at: number; text: string }[]>([]);
  const [agent, setAgent] = useState<AgentState>();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("pilot") === "auto") setMode("auto");
  }, []);

  // Tap rules and last rotation are saved per wallet in this browser. Auto rules live onchain.
  useEffect(() => {
    if (!address) return;
    setRules(read(RULES_KEY(address), DEFAULT_RULES));
    const l = read<{ at?: number }>(LAST_KEY(address), {});
    setLastAt(l.at);
  }, [address]);
  const update = (patch: Partial<AutoRules>) => {
    const next = { ...rules, ...patch };
    setRules(next);
    try {
      if (address) localStorage.setItem(RULES_KEY(address), JSON.stringify(next));
    } catch {}
  };

  // When Auto is already on, show the rules the agent actually follows.
  const pilot = ap.state?.pilot;
  useEffect(() => {
    if (mode === "auto" && pilot && pilot.minInterval > 0) {
      setRules(rulesFromPilot(pilot));
      setSlippage(String(pilot.maxSlippageBps / 100));
    }
    // Re-sync only when the onchain pilot changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pilot?.minInterval, pilot?.minEdgeBps, pilot?.cutAtBps, pilot?.maxSlippageBps, pilot?.autoRotate, pilot?.cutLosers, pilot?.weekendPause]);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/leaderboard")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((lb: Leaderboard) => live && setBoard(lb.baskets))
        .catch(() => {});
    load();
    setNow(Date.now());
    const a = setInterval(load, 5 * 60_000);
    const b = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      live = false;
      clearInterval(a);
      clearInterval(b);
    };
  }, []);

  // The agent's public state and its log lines for this wallet.
  useEffect(() => {
    if (mode !== "auto") return;
    let live = true;
    const q = address ? `?user=${address}` : "";
    fetch(`/api/autopilot${q}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((s: AgentState) => live && setAgent(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [mode, address, now, ap.hashes]);

  const byAddr = useMemo(() => new Map(Object.values(stocks).filter((s) => s.address).map((s) => [s.address!.toLowerCase(), s])), [stocks]);

  // Tap: what the wallet holds. Auto: what sits inside AutoPilot. Both valued at NAV and summed per basket.
  useEffect(() => {
    if (!address) return setHeld({});
    const toBaskets = (bySym: Record<string, number>) =>
      setHeld(Object.fromEntries(baskets.map((b) => [b.id, b.legs.reduce((s, l) => s + (bySym[l.symbol] ?? 0), 0)])));
    if (mode === "auto") {
      const bySym: Record<string, number> = {};
      for (const [t, raw] of Object.entries(ap.state?.inside ?? {})) {
        const s = byAddr.get(t);
        if (s) bySym[s.symbol] = Number(formatUnits(raw, s.decimals ?? 8)) * (s.nav ?? 0);
      }
      return toBaskets(bySym);
    }
    const list = Object.values(stocks).filter((s) => s.address);
    let live = true;
    Promise.all(
      list.map((s) =>
        publicClient
          .readContract({ address: s.address as Address, abi: erc20Abi, functionName: "balanceOf", args: [address] })
          .then((v) => [s.symbol, Number(formatUnits(v, s.decimals ?? 8)) * (s.nav ?? 0)] as const)
      ),
    ).then(
      (rows) => live && toBaskets(Object.fromEntries(rows)),
      () => {}, // Not known is not zero. It is read again with the next prices.
    );
    return () => {
      live = false;
    };
  }, [address, stocks, baskets, now, mode, ap.state, byAddr]);

  const lastRotate = mode === "auto" ? (pilot?.lastTrade ? pilot.lastTrade * 1000 : undefined) : lastAt;
  // The contract trades only the stocks it was deployed with. Auto skips baskets that hold any other.
  const inContract = ap.state?.inside;
  const field = useMemo(() => {
    if (mode !== "auto" || !inContract) return board;
    const ok = new Set(baskets.filter((b) => b.legs.every((l) => stocks[l.symbol]?.address && stocks[l.symbol].address!.toLowerCase() in inContract)).map((b) => b.id));
    return board.filter((b) => ok.has(b.id));
  }, [mode, inContract, board, baskets, stocks]);
  const decision: AutoDecision | undefined = useMemo(
    () => (now && field.length ? decide({ rules, board: field, heldUsd: held, marketClosed: marketClosed(now), lastRotateAt: lastRotate, now }) : undefined),
    [rules, field, held, lastRotate, now],
  );

  // Tap log: a new line whenever the decision changes.
  useEffect(() => {
    if (!decision) return;
    setLog((l) => (l[0]?.text === decision.reason ? l : [{ at: Date.now(), text: decision.reason }, ...l].slice(0, 8)));
  }, [decision]);

  const name = (id: string) => baskets.find((b) => b.id === id)?.name ?? id;
  const approve = (from: string, to: string) => {
    try {
      if (address) localStorage.setItem(LAST_KEY(address), JSON.stringify({ at: Date.now() }));
    } catch {}
    setLastAt(Date.now());
    onApprove(from, to);
  };

  // ---- Auto mode numbers
  const insideUsdc = ap.state?.inside[USDC_BASE.toLowerCase()] ?? 0n;
  const insideUsd =
    Number(formatUnits(insideUsdc, 6)) +
    Object.entries(ap.state?.inside ?? {}).reduce((s, [t, raw]) => {
      const st = byAddr.get(t);
      return st ? s + Number(formatUnits(raw, st.decimals ?? 8)) * (st.nav ?? 0) : s;
    }, 0);
  let depositRaw = 0n;
  try {
    depositRaw = deposit.trim() ? parseUnits(deposit.trim(), 6) : 0n;
  } catch {
    depositRaw = -1n;
  }
  const slip = Number(slippage);
  const slipOk = Number.isFinite(slip) && slip >= 0.1 && slip <= AP_MAX_SLIPPAGE_PCT;
  const agentAddr = agent?.agent ?? undefined;
  const isOn = !!pilot?.on && !!agentAddr && pilot.agent.toLowerCase() === agentAddr.toLowerCase();
  const firstDepositOk = insideUsd >= AP_MIN_DEPOSIT_USDC || depositRaw >= BigInt(AP_MIN_DEPOSIT_USDC) * 1_000_000n;
  const depositOk = depositRaw >= 0n && depositRaw <= (ap.state?.walletUsdc ?? 0n);
  const changed = !pilot || !isOn || !sameRules(rules, rulesFromPilot(pilot)) || Math.round(slip * 100) !== pilot.maxSlippageBps;
  const apAddr = AUTOPILOT;
  const busy = ap.status === "confirming" || ap.status === "pending";
  const canSave = !!agentAddr && !geoBlocked && slipOk && depositOk && firstDepositOk && (changed || depositRaw > 0n) && !busy;

  return (
    <div className="card pad ap">
      <div role="tablist" aria-label={tr("AutoPilot mode")} className="ap-modes">
        {(["tap", "auto"] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
            {m === "tap" ? tr("Tap to approve") : tr("Auto")}
          </button>
        ))}
      </div>
      <div className="ap-rules">
        <label className="ap-rule">
          <input type="checkbox" checked={rules.autoRotate} onChange={(e) => update({ autoRotate: e.target.checked })} />
          <span>{tr.rich("Rotate into the 7-day leader when it beats my basket by{0}pts", <AmountInput className="input num ap-num" value={String(rules.minEdgePct)} onValue={(v) => v && update({ minEdgePct: Number(v) || 0 })} />)}</span>
        </label>
        <label className="ap-rule">
          <input type="checkbox" checked={rules.cutLosers} onChange={(e) => update({ cutLosers: e.target.checked })} />
          <span>{tr.rich("Cut a losing basket when it's down{0}% over 7 days", <AmountInput className="input num ap-num" value={String(Math.abs(rules.cutAtPct))} onValue={(v) => v && update({ cutAtPct: -Math.min(90, Number(v) || 0) })} />)}</span>
        </label>
        <label className="ap-rule">
          <input
            type="checkbox"
            checked={mode === "auto" || rules.weekendPause}
            disabled={mode === "auto"}
            onChange={(e) => update({ weekendPause: e.target.checked })}
          />
          <span>{tr("Pause while markets are closed")}{" "}</span>
        </label>
        <label className="ap-rule">
          <span style={{ marginLeft: 26 }}>{tr.rich("At most one move every{0}days", <input className="input num ap-num" inputMode="numeric" value={rules.cadenceDays} onChange={(e) => update({ cadenceDays: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />)}</span>
        </label>
        {mode === "auto" && (
          <label className="ap-rule">
            <span style={{ marginLeft: 26 }}>
              <Term label="Max slippage">{tr("Max slippage vs NAV")}</Term>
              <AmountInput className="input num ap-num" value={slippage} onValue={setSlippage} />%
            </span>
          </label>
        )}
      </div>
      {mode === "auto" && rules.cadenceDays < 1 && <p className="muted" style={{ fontSize: 13 }}>{tr("Auto moves at most once a day, so 0 days is saved as 1.")}</p>}

      {!address ? (
        <div style={{ marginTop: 14 }}>
          <ConnectPrompt />
        </div>
      ) : (
        <div className="ap-decision">
          {mode === "auto" && (
            <div style={{ marginBottom: 14 }}>
              <div className="eyebrow">{tr("Your AutoPilot")}</div>
              {!apAddr ? (
                <p className="ap-soon">{tr("Auto mode turns on once the AutoPilot contract is live. Until then, use Tap to approve.")}</p>
              ) : (
                <>
                  <div className="ap-stats">
                    <div>
                      <span className="muted">{tr("Status")}</span>
                      <strong>{isOn ? tr("On") : pilot?.on ? tr("On, other agent") : tr("Off")}</strong>
                    </div>
                    <div>
                      <span className="muted">{tr("Inside AutoPilot")}</span>
                      <strong className="num">{usd(insideUsd)}</strong>
                    </div>
                    <div>
                      <span className="muted">{tr("In your wallet")}</span>
                      <strong className="num">{tr.rich("{0} USDC", usd(Number(formatUnits(ap.state?.walletUsdc ?? 0n, 6))))}</strong>
                    </div>
                  </div>
                  <label className="ap-rule" style={{ marginTop: 12 }}>
                    <span>{tr.rich("Add{0}USDC {1}", <AmountInput className="input num ap-num" style={{ width: 90 }} placeholder="0" value={deposit} onValue={setDeposit} />, insideUsd < AP_MIN_DEPOSIT_USDC ? `(at least ${AP_MIN_DEPOSIT_USDC} to start)` : "(optional)")}</span>
                  </label>
                  {geoBlocked && <p className="err" role="alert">{tr("Trading isn't available in your region.")}</p>}
                  {!agentAddr && <p className="err" role="alert">{tr("The agent isn't running yet. Try again soon.")}</p>}
                  {depositRaw < 0n && <p className="err" role="alert">{tr("Enter a valid USDC amount.")}</p>}
                  {depositRaw > (ap.state?.walletUsdc ?? 0n) && <p className="err" role="alert">{tr("That's more USDC than your wallet holds.")}</p>}
                  {!slipOk && <p className="err" role="alert">{tr.rich("Slippage must be between 0.1% and {0}%.", AP_MAX_SLIPPAGE_PCT)}</p>}
                  <button
                    className="btn btn-blue"
                    style={{ width: "100%", marginTop: 12 }}
                    disabled={!canSave}
                    onClick={() => agentAddr && ap.save({ agent: agentAddr, on: true, rules, slippagePct: slip, deposit: depositRaw > 0n ? depositRaw : 0n }).then(() => setDeposit(""))}
                  >
                    {busy ? tr(ap.step) ?? tr("Working…") : isOn ? (changed ? tr("Save new rules onchain") : tr("Add USDC")) : tr("Turn on Auto with these rules")}
                  </button>
                  {isOn && (
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      <button aria-busy={Boolean(busy) || undefined}
                        className="btn"
                        style={{ flex: 1 }}
                        disabled={busy || !slipOk}
                        onClick={() => agentAddr && ap.save({ agent: agentAddr, on: false, rules, slippagePct: slip, deposit: 0n })}
                      >{tr("Pause agent")}</button>
                      <button aria-busy={Boolean(busy) || undefined} className="btn" style={{ flex: 1 }} disabled={busy || insideUsd <= 0} onClick={() => ap.exit()}>{tr("Withdraw everything")}</button>
                    </div>
                  )}
                  {!isOn && insideUsd > 0 && (
                    <button aria-busy={Boolean(busy) || undefined} className="btn" style={{ width: "100%", marginTop: 8 }} disabled={busy} onClick={() => ap.exit()}>{tr("Withdraw everything")}</button>
                  )}
                  {ap.error && <p className="err" role="alert">{tr(ap.error)}</p>}
                  {ap.status === "success" && ap.hashes[0] && (
                    <Success kind="autopilot" />
                  )}
                  <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{tr("Contract:")}{" "}
                    <a href={basescanAddress(apAddr)} target="_blank" rel="noreferrer" className="mono">
                      {apAddr.slice(0, 6)}…{apAddr.slice(-4)}
                    </a>
                    {agentAddr && (
                      <>{tr.rich("{0}Agent: {1}", " · ", <a href={basescanAddress(agentAddr)} target="_blank" rel="noreferrer" className="mono">
                          {agentAddr.slice(0, 6)}…{agentAddr.slice(-4)}
                        </a>)}</>
                    )}
                    {typeof agent?.rebalances === "number" && tr(` · ${agent.rebalances} agent moves onchain`)}
                  </p>
                </>
              )}
            </div>
          )}

          <div className="eyebrow">{mode === "auto" ? tr("What the agent sees now") : tr("Agent decision")}</div>
          {!decision && (
            <div style={{ marginTop: 10 }}>
              <BoneBox label="Reading the 7-day NAV board…">
                <span className="bone-name">
                  <Bone w={140} h={16} />
                  <Bone w={260} />
                </span>
              </BoneBox>
            </div>
          )}
          {decision && (
            <>
              <p style={{ margin: "8px 0 0", fontWeight: 600 }}>
                {decision.action === "rotate" ? tr(`Rotate ${name(decision.from)} → ${name(decision.to)}`) : decision.action === "buy" ? tr(`Buy ${name(decision.to)}`) : tr("Hold")}
              </p>
              <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>{tr(decision.reason)}</p>
              {mode === "tap" && decision.action === "rotate" && (
                <button className="btn btn-blue" style={{ width: "100%", marginTop: 12 }} onClick={() => approve(decision.from, decision.to)}>{tr("Review and approve")}</button>
              )}
              {mode === "tap" && decision.action === "buy" && (
                <button className="btn btn-blue" style={{ width: "100%", marginTop: 12 }} onClick={() => onApprove("", decision.to)}>{tr.rich("Buy {0}", name(decision.to))}</button>
              )}
            </>
          )}

          {mode === "tap" && log.length > 0 && (
            <div className="ag-log" style={{ marginTop: 12 }}>
              {log.map((l) => (
                <div key={l.at + l.text} className="ag-line">
                  <span className="num ag-time">{tr.rich("{0} UTC", new Date(l.at).toISOString().slice(11, 16))}</span>
                  <span>{tr(l.text)}</span>
                </div>
              ))}
            </div>
          )}
          {mode === "auto" && apAddr && (
            <div className="ag-log" style={{ marginTop: 12 }}>
              {!agent?.entries?.length && (
                <div className="ag-line">
                  <span className="num ag-time">--:--</span>
                  <span>{isOn ? tr("Waiting for the agent's next check.") : tr("Turn on Auto and the agent's moves show up here.")}</span>
                </div>
              )}
              {agent?.entries?.map((l) => (
                <div key={l.at + l.text} className="ag-line">
                  <span className="num ag-time">{tr.rich("{0} UTC", new Date(l.at).toISOString().slice(11, 16))}</span>
                  <span>
                    {l.action === "rotate" || l.action === "buy" ? (l.error ? tr("Tried: ") : tr("Moved: ")) : ""}
                    {tr(l.text)}
                    {l.tx && (
                      <>
                        {" "}
                        <a href={basescanTx(l.tx)} target="_blank" rel="noreferrer">{tr("tx")}</a>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
