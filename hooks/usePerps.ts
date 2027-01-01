"use client";
/** Stock perps: the wallet's one-time setup, then orders signed by this browser's trading key. See lib/perps.ts. */
import { useSayIfAway } from "@/lib/undo";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Address, WalletClient } from "viem";
import { base } from "viem/chains";
import { DATA_SUFFIX, requireDataSuffix, withBuilderCode } from "@/lib/attribution";
import { publicClient } from "@/lib/publicClient";
import { gasFor } from "@/lib/gas";
import { getBaseCapabilities, isUserRejection, sendBundle, shortError } from "@/lib/walletCaps";
import { waitBundle, waitMined } from "@/lib/waitMined";
import { sendCallsCapabilities } from "@/lib/paymaster";
import { prepareSequential, stepText } from "@/lib/permit";
import { resolveSigner } from "@/lib/signer";
import { reportTxs } from "@/lib/reportTx";
import { PERPS_CODE, PERPS_FEE_PCT, assertSetup, feeLimit, marginLimit, perpTicker, revokeCall, setupCalls, type PerpMarket, type PerpOrder, type PerpPosition, type PerpSide, type SetupCall, type SetupNeed } from "@/lib/perps";
import * as desk from "@/lib/perpClient";
import { perpTrades, type PerpTrade } from "@/lib/perpTrades";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Ready = { margin: bigint; fee: bigint; live: boolean };

/**
 * Done as soon as the positions show it. They decide, not the relay's answer: an order can fill while the relay is still
 * confirming or has timed out. A real refusal from the relay stops the wait at once.
 */
async function settle(order: Promise<unknown>, shown: () => Promise<boolean>, sent: () => void, late: string) {
  let refused: { why: unknown } | undefined;
  let sentAt = 0;
  order.then(
    () => {
      sentAt = Date.now();
      sent();
    },
    (why) => {
      if ((why as Error)?.name === "RelayTimeoutError") sentAt = Date.now();
      else refused = { why };
    },
  );
  const start = Date.now();
  for (;;) {
    await wait(1_500);
    if (await shown().catch(() => false)) return;
    if (refused) throw refused.why;
    if (sentAt ? Date.now() - sentAt > 30_000 : Date.now() - start > 60_000) throw new Error(late);
  }
}

/** What went wrong with an order, in plain words. */
function orderError(e: unknown): string {
  const name = (e as Error)?.name ?? "";
  if (name === "GeoRestrictedError") return "Perps aren't available in your region.";
  if (name === "RateLimitedError") return "Too many orders at once. Wait a moment, then try again.";
  if (name === "DelegationError") return "Trading is disabled. Enable it again.";
  if (name === "ValidationError" || name === "SimulationFailedError") return "The market didn't accept this order. Check the size and leverage, then try again.";
  if (/^(Relay|Upstream|Api|Rpc)/.test(name)) return "The order didn't go through. Check your positions below before trying again.";
  return shortError(e);
}

export function usePerps(signer: WalletClient | undefined, account: Address | undefined, markets: PerpMarket[]) {
  const sayIfAway = useSayIfAway();
  const [ready, setReady] = useState<Ready>();
  const [list, setList] = useState<PerpPosition[]>();
  const [orders, setOrders] = useState<PerpOrder[]>();
  const [status, setStatus] = useState<"idle" | "busy" | "error">("idle");
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  /** The last thing that worked, for the receipt. */
  const [done, setDone] = useState<{ kind: "perp" | "perpClose" | "perpLimit"; symbol: string; side: PerpSide }>();
  /** Closed trades, newest first, and whether there are older ones. */
  const [trades, setTrades] = useState<{ list: PerpTrade[]; more: boolean }>();
  /** The trade that was just closed here, once Veranta's history has it. */
  const [closed, setClosed] = useState<PerpTrade>();
  const who = useRef(account);
  who.current = account;
  const pairs = useRef(markets);
  pairs.current = markets;

  const check = useCallback(async (a: Address): Promise<Ready> => {
    const s = desk.readSession(a);
    const [allow, live] = await Promise.all([desk.allowances(a), s ? desk.sessionLive(a, s) : false]);
    const r = { ...allow, live };
    if (who.current === a) setReady(r);
    return r;
  }, []);
  const loadPositions = useCallback(async (a: Address) => {
    const b = await desk.book(a, pairs.current);
    if (who.current === a) {
      setList(b.positions);
      setOrders(b.orders);
    }
    return b;
  }, []);

  const loadTrades = useCallback(async (a: Address) => {
    const r = await perpTrades(a, 1, 100);
    if (who.current === a) setTrades({ list: r.trades, more: r.pages > 1 });
    return r.trades;
  }, []);

  const known = markets.length > 0;
  useEffect(() => {
    setReady(undefined);
    setList(undefined);
    setOrders(undefined);
    setDone(undefined);
    setTrades(undefined);
    setClosed(undefined);
    setError(undefined);
    if (!account || !known) return;
    loadPositions(account).catch(() => {});
    loadTrades(account).catch(() => {});
    const slow = setInterval(() => document.visibilityState === "visible" && loadTrades(account).catch(() => {}), 60_000);
    const t = setInterval(() => document.visibilityState === "visible" && loadPositions(account).catch(() => {}), 15_000);
    // Without this answer the button can't know what to offer, so it is asked again until it comes.
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = () => void check(account).catch(() => (again = setTimeout(ask, 4_000)));
    ask();
    return () => {
      clearInterval(t);
      clearInterval(slow);
      clearTimeout(again);
    };
  }, [account, known, check, loadPositions, loadTrades]);

  const run = useCallback(async (job: (a: Address) => Promise<void>, order?: string) => {
    const a = who.current;
    if (!a) return;
    setStatus("busy");
    setError(undefined);
    setDone(undefined);
    try {
      await job(a);
      setStatus("idle");
    } catch (e) {
      setStatus(isUserRejection(e) ? "idle" : "error");
      if (!isUserRejection(e)) {
        setError(orderError(e));
        if (order) sayIfAway(`Your ${perpTicker(order)} order needs a look`, "/perps");
      }
    } finally {
      setStep(undefined);
    }
  }, [sayIfAway]);

  /** Plain transactions from the user's wallet: one confirm when it bundles, one by one when it doesn't. */
  const sendCalls = useCallback(async (wc: WalletClient, a: Address, calls: SetupCall[], session: Address, need?: SetupNeed) => {
    const suffix = requireDataSuffix();
    for (const c of calls) assertSetup(c, session, need);
    const caps = await getBaseCapabilities(wc, a);
    if (caps.atomic && calls.length > 1) {
      setStep("Confirm in your wallet");
      const { id } = await sendBundle(wc, {
        account: a,
        chain: base,
        forceAtomic: true,
        calls: calls.map((c) => ({ to: c.to, value: 0n, data: caps.dataSuffix ? c.data : withBuilderCode(c.data) })),
        capabilities: sendCallsCapabilities(caps, suffix),
      });
      setStep("Waiting for Base confirmation");
      const st = await waitBundle(wc, id);
      if (st.status !== "success") throw new Error("The setup didn't go through. Nothing moved.");
      reportTxs([...new Set((st.receipts ?? []).map((r) => r.transactionHash))]);
      return;
    }
    const { plan, simulated } = await prepareSequential(wc, a, calls, (t) => setStep(t));
    let prev: bigint | undefined;
    for (const [i, c] of plan.entries()) {
      setStep(stepText(c, i, plan.length, simulated));
      const hash = await wc.sendTransaction({ account: a, chain: base, ...(await gasFor(a, c, prev)), to: c.to, data: withBuilderCode(c.data) });
      setStep("Waiting for confirmation");
      const r = await waitMined(hash);
      prev = r.blockNumber;
      if (r.status !== "success") throw new Error(`${c.label} didn't go through.`);
      reportTxs([r.transactionHash]);
    }
  }, []);

  const needFor = useCallback((r: Ready, margin: bigint, fee: bigint): SetupNeed => ({ margin: r.margin < margin ? marginLimit(margin) : 0n, fee: PERPS_CODE && r.fee < fee ? feeLimit(fee) : 0n, key: !r.live }), []);

  /** Enable Trading: limits for margin and fee, and this browser's key. Only what is missing. */
  const setup = useCallback(
    (margin: bigint, fee: bigint) =>
      run(async (a) => {
        setStep("Getting ready");
        const need = needFor(await check(a), margin, fee);
        if (!need.margin && !need.fee && !need.key) return;
        const wc = await resolveSigner(signer);
        if ((await wc.getChainId()) !== base.id) await wc.switchChain({ id: base.id });
        const kept = desk.readSession(a);
        // A key from a try that seemed to fail may still arrive on Base, so it is used again instead of being replaced.
        const session = need.key && !(kept && kept.expiry > Date.now() / 1000 + 7 * 86_400) ? desk.newSession() : kept;
        if (!session) throw new Error("This browser lost its trading key. Reload the page and try again.");
        // Kept before the wallet is asked, so a key that got turned on can always be used or turned off.
        if (need.key) desk.saveSession(a, session);
        const { atomic } = await getBaseCapabilities(wc, a);
        // 0xef0100 = an ordinary wallet with a smart feature switched on (EIP-7702). Its signatures still work.
        const code = (await publicClient.getCode({ address: a })) ?? "0x";
        const contract = code.length > 2 && !code.toLowerCase().startsWith("0xef0100");
        let signed = false;
        if (!atomic && !contract) {
          try {
            await desk.setupBySignature(wc, a, session, need, setStep);
            signed = true;
          } catch (e) {
            if (isUserRejection(e) || e instanceof desk.GuardError) throw e;
            console.warn("[perps] free setup didn't work, using plain transactions", e);
          }
        }
        if (!signed) {
          const left = needFor(await check(a), margin, fee);
          await sendCalls(wc, a, setupCalls(left, session.address, session.expiry), session.address, left);
        }
        // Veranta's own copy of the chain can be a few seconds behind.
        for (let i = 0; i < 15; i++) {
          setStep("Enabling trading");
          const n = needFor(await check(a), margin, fee);
          if (!n.margin && !n.fee && !n.key) return;
          await wait(2_000);
        }
        throw new Error("The setup is taking longer than usual. Reload the page in a minute.");
      }),
    [run, check, needFor, sendCalls, signer],
  );

  /** The key that signs, or a plain reason why there is none. */
  const key = (a: Address) => {
    const s = desk.readSession(a);
    if (!s) throw new Error("Trading is disabled. Enable it again.");
    return s;
  };

  const open = useCallback(
    (m: PerpMarket, t: Omit<desk.Ticket, "pair">) =>
      run(async (a) => {
        const s = key(a);
        setStep("Placing order");
        const b = await loadPositions(a);
        // Filled = more margin in this market on this side. Veranta can add an order to a position you already have, so
        // waiting for a new one could miss a fill, and someone might order twice.
        const inMarket = (l: { pair: number; side: PerpSide; margin: number }[]) => l.reduce((s, x) => s + (x.pair === m.pair && x.side === t.side ? x.margin : 0), 0);
        const grown = (now: number, was: number) => now - was > Number(t.margin) * 0.5;
        await settle(
          desk.openOrder(a, s, { ...t, pair: m.pair }),
          async () => {
            const now = await loadPositions(a);
            const filled = grown(inMarket(now.positions), inMarket(b.positions));
            // A limit order at a good price can fill before it ever rests.
            return t.limit ? filled || grown(inMarket(now.orders), inMarket(b.orders)) : filled;
          },
          () => setStep(t.limit ? "Placing order" : "Filling order"),
          "The order wasn't filled in time. If it doesn't show up below in a minute, your USDC comes back.",
        );
        setDone({ kind: t.limit ? "perpLimit" : "perp", symbol: m.symbol, side: t.side });
        sayIfAway(`${perpTicker(m.symbol)} ${t.limit ? "limit order placed" : "order filled"}`, "/perps");
        check(a).catch(() => {});
      }, m.symbol),
    [run, loadPositions, check, sayIfAway],
  );

  const cancel = useCallback(
    (o: PerpOrder) =>
      run(async (a) => {
        setStep("Canceling");
        await settle(desk.cancelOrder(a, key(a), o), async () => !(await loadPositions(a)).orders.some((x) => x.id === o.id), () => {}, "The cancel is taking longer than usual. Check Open Orders in a minute.");
      }),
    [run, loadPositions],
  );

  const setTriggers = useCallback(
    (p: PerpPosition, tp?: number, sl?: number) =>
      run(async (a) => {
        setStep("Saving");
        await desk.setTriggers(a, key(a), p, tp, sl);
        await loadPositions(a);
      }),
    [run, loadPositions],
  );

  const close = useCallback(
    (p: PerpPosition) =>
      run(async (a) => {
        const s = key(a);
        setStep("Closing");
        const same = (x: PerpPosition) => x.id === p.id && x.openedAt === p.openedAt;
        // The size as it is now, not as it was when the sheet opened.
        const now = (await loadPositions(a)).positions.find(same);
        if (!now) throw new Error("This position is already closed.");
        await settle(
          desk.closeOrder(a, s, now),
          async () => !(await loadPositions(a)).positions.some(same),
          () => {},
          "The close wasn't filled in time. The position stays open until it is.",
        );
        setDone({ kind: "perpClose", symbol: p.symbol, side: p.side });
        sayIfAway(`${perpTicker(p.symbol)} position closed`, "/perps");
        check(a).catch(() => {});
        // The history follows a few seconds later. It has the final numbers for the PNL card.
        void (async () => {
          for (let i = 0; i < 12 && who.current === a; i++) {
            const t = (await loadTrades(a).catch(() => [])).find((x) => x.symbol === p.symbol && x.side === p.side && Math.abs(x.entry / p.entry - 1) < 1e-6 && x.closedAt >= (p.openedAt ?? 0));
            if (t) return setClosed(t);
            await wait(2_000);
          }
        })();
      }, p.symbol),
    [run, loadPositions, loadTrades, check, sayIfAway],
  );

  /** Turn this browser's key off on Base, then forget it. */
  const turnOff = useCallback(
    () =>
      run(async (a) => {
        const s = desk.readSession(a);
        if (!s) return;
        await sendCalls(await resolveSigner(signer), a, [revokeCall(s.address)], s.address);
        desk.dropSession(a);
        setReady((r) => r && { ...r, live: false });
      }),
    [run, sendCalls, signer],
  );

  /** Undefined while it isn't known yet. */
  const isReady = (margin: bigint, fee: bigint) => {
    if (!ready) return undefined;
    const n = needFor(ready, margin, fee);
    return !n.margin && !n.fee && !n.key;
  };

  return { positions: list, orders, trades, closed, clearClosed: () => setClosed(undefined), live: ready?.live === true, isReady, setup, open, close, cancel, setTriggers, turnOff, busy: status === "busy", step, error, done, feePct: PERPS_CODE ? PERPS_FEE_PCT : 0, builderCodeConfigured: !!DATA_SUFFIX };
}
