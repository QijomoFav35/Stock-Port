"use client";
/** Footer language picker. Saves the choice in a cookie, then re-renders the page in that language. */
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import Icon from "@/components/Icon";
import { useLang } from "@/components/LangProvider";
import { LANGS, LANG_COOKIE, type Lang } from "@/lib/i18n";

export default function LangSelect() {
  const { lang, t } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--g60)" }}>
      <Icon name="ph-globe" size={16} />
      <span className="sr-only">{t("foot.language")}</span>
      <select
        aria-label={t("foot.language")}
        value={lang}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as Lang;
          document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
          start(() => router.refresh());
        }}
        style={{ font: "inherit", color: "var(--ink)", background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 999, padding: "6px 12px" }}
      >
        {LANGS.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
