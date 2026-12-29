"use client";
/**
 * Dashboard body: your own wallet, or any wallet looked up by 0x address or name.base.eth, read-only.
 * A lookup never signs anything: Portfolio and MyLoan get no signer and hide their actions.
 * The looked-up wallet lives in ?address= so the view can be shared.
 */
import { useEffect, useState } from "react";
import { getAddress, isAddress, type Address } from "viem";
import Portfolio from "@/components/Portfolio";
import MyLoan from "@/components/MyLoan";
import { isBasename, resolveBasename } from "@/lib/basename";
import { shortAddr } from "@/lib/format";
import type { StockInfo } from "@/components/BasketDesk";
import { useTr } from "@/components/LangProvider";

export default function DashboardView({ stocks, pricesDown }: { stocks: Record<string, StockInfo>; pricesDown?: boolean }) {
  const tr = useTr();
  const [input, setInput] = useState("");
  const [viewAs, setViewAs] = useState<Address>();
  const [label, setLabel] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();

  const look = async (raw: string, push = true) => {
    const q = raw.trim();
    setErr(undefined);
    if (!q) return;
    setBusy(true);
    try {
      let a: Address | undefined;
      if (isAddress(q, { strict: false })) a = getAddress(q);
      else if (isBasename(q)) {
        a = await resolveBasename(q).catch(() => {
          throw new Error("Couldn't reach Base to look up that name. Try again.");
        });
        if (!a) throw new Error(`${q} doesn't point to an address.`);
      } else throw new Error("Paste a 0x address or a name ending in .base.eth.");
      setViewAs(a);
      setLabel(isAddress(q, { strict: false }) ? undefined : q.toLowerCase());
      if (push) {
        const u = new URL(window.location.href);
        u.searchParams.set("address", q);
        window.history.replaceState(null, "", u);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("address");
    if (q) {
      setInput(q);
      void look(q, false);
    }
  }, []);

  const clear = () => {
    setViewAs(undefined);
    setLabel(undefined);
    setInput("");
    setErr(undefined);
    const u = new URL(window.location.href);
    u.searchParams.delete("address");
    window.history.replaceState(null, "", u);
  };

  return (
    <>
      {viewAs && (
        <p style={{ margin: "0 0 12px", fontSize: 13 }}>{tr.rich("Viewing {0}, read-only. {1}", label ? `${label} (${shortAddr(viewAs)})` : shortAddr(viewAs), <button type="button" className="linkish" onClick={clear}>{tr("Back to my wallet")}</button>)}</p>
      )}
      <Portfolio key={viewAs ?? "me"} stocks={stocks} pricesDown={pricesDown} viewAs={viewAs} />
      <div id="loan">
        <MyLoan key={`loan-${viewAs ?? "me"}`} viewAs={viewAs} />
      </div>
      <form
        id="lookup-wallet"
        className="card pad"
        style={{ marginTop: 16, display: "grid", gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          void look(input);
        }}
      >
        <label style={{ fontSize: 13, color: "var(--g60)" }} htmlFor="lookup">{tr("Look up any wallet, no connection needed")}</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="lookup"
            className="input num"
            placeholder={tr("0x… or name.base.eth")}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            style={{ flex: 1, minWidth: 0, marginTop: 0 }}
          />
          <button className="btn btn-blue" type="submit" disabled={busy || !input.trim()} aria-busy={busy || undefined}>
            {busy ? tr("Looking…") : tr("View")}
          </button>
        </div>
        {err && (
          <p className="err" role="alert" style={{ margin: 0 }}>
            {tr(err)}
          </p>
        )}
      </form>
    </>
  );
}
