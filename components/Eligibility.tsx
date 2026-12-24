"use client";
/** The eligibility tick every trade needs, remembered in this browser. One box for every card. */
import { useCallback, useEffect, useState } from "react";
import EligibilityText from "@/components/EligibilityText";

const KEY = "sp_attest_non_us";

export function useEligible() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    try {
      setOk(localStorage.getItem(KEY) === "1");
    } catch {}
  }, []);
  const set = useCallback((v: boolean) => {
    setOk(v);
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {}
  }, []);
  return [ok, set] as const;
}

export default function Eligibility({ ok, onChange }: { ok: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ax-check">
      <input type="checkbox" checked={ok} onChange={(e) => onChange(e.target.checked)} />
      <EligibilityText />
    </label>
  );
}
