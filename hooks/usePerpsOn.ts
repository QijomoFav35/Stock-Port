"use client";
import { useEffect, useState } from "react";

let asked: Promise<boolean> | undefined;
/** Whether stock perps may be shown to this visitor. False until the country check has answered. One request per visit. */
export function usePerpsOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let dead = false;
    asked ??= fetch("/api/geo")
      .then((r) => r.json())
      .then((g: { perpsBlocked?: boolean }) => g.perpsBlocked === false)
      .catch(() => {
        asked = undefined;
        return false;
      });
    void asked.then((v) => !dead && setOn(v));
    return () => {
      dead = true;
    };
  }, []);
  return on;
}
