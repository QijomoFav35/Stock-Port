"use client";
import { useEffect, useState } from "react";

/** What this visitor's country allows. */
export type May = { trade: boolean; perps: boolean };
const NOTHING: May = { trade: false, perps: false };

let asked: Promise<May> | undefined;
/** Nothing is allowed until the country check has answered. One request per visit. */
export function useRegion(): May {
  const [may, setMay] = useState(NOTHING);
  useEffect(() => {
    let dead = false;
    asked ??= fetch("/api/geo")
      .then((r) => r.json())
      .then((g: { tradingBlocked?: boolean; perpsBlocked?: boolean }) => ({ trade: g.tradingBlocked === false, perps: g.perpsBlocked === false }))
      .catch(() => {
        asked = undefined;
        return NOTHING;
      });
    void asked.then((v) => !dead && setMay(v));
    return () => {
      dead = true;
    };
  }, []);
  return may;
}

/** Whether stock perps may be shown to this visitor. */
export const usePerpsOn = () => useRegion().perps;
