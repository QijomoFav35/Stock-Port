"use client";
/** The perps link on the home page. It waits for the country check, and stays hidden where perps are off. */
import Link from "next/link";
import { useEffect, useState } from "react";

export default function PerpsPill({ max }: { max: number }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let dead = false;
    fetch("/api/geo")
      .then((r) => r.json())
      .then((g: { perpsBlocked?: boolean }) => !dead && setOn(g.perpsBlocked === false))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, []);
  return (
    <p className="new-slot">
      {on && (
        <Link href="/perps" className="new-pill">
          <b>New</b>Stock perps: go long or short, up to {max}x
        </Link>
      )}
    </p>
  );
}
