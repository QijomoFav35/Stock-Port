"use client";
/** Long texts exist in English only for now. In another language these pages say so. */
import { usePathname } from "next/navigation";
import { useLang } from "@/components/LangProvider";

const ENGLISH = ["/docs", "/terms", "/privacy", "/risks", "/next", "/agent", "/agents", "/communities", "/learn"];

export default function EnglishNote() {
  const path = usePathname();
  const { lang, tr } = useLang();
  if (lang === "en" || !ENGLISH.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  return (
    <p className="wrap muted" style={{ textAlign: "center", fontSize: 14, margin: "12px auto 0" }}>
      {tr("This page is in English for now.")}
    </p>
  );
}
