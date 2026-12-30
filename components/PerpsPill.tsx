"use client";
/** The perps link on the home page. It waits for the country check, and stays hidden where perps are off. */
import Link from "next/link";
import { useTr } from "@/components/LangProvider";
import { usePerpsOn } from "@/hooks/usePerpsOn";

export default function PerpsPill({ max }: { max: number }) {
  const tr = useTr();
  const on = usePerpsOn();
  return (
    <p className="new-slot">
      {on && (
        <Link href="/perps" className="new-pill">{tr.rich("{0}Stock perps: go long or short, up to {1}x", <b>{tr("New")}</b>, max)}</Link>
      )}
    </p>
  );
}
