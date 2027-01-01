"use client";
/**
 * Every number field. It shows what was typed while the field is in use and hands on a plain number (lib/amount.ts), so
 * "1,000" is never read as 1 and a decimal point isn't lost while typing.
 */
import { useState, type InputHTMLAttributes } from "react";
import { useLang } from "@/components/LangProvider";
import { readAmount, usesDecimalComma } from "@/lib/amount";
import { htmlLang } from "@/lib/i18n";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "inputMode"> & { value: string; onValue: (v: string) => void };

export default function AmountInput({ value, onValue, ...rest }: Props) {
  /** `seen`: the value the page held after the last key. A different one later came from a button or a reset. */
  const [draft, setDraft] = useState<{ text: string; seen?: string }>();
  if (draft && draft.seen === undefined) setDraft({ ...draft, seen: value });
  else if (draft && draft.seen !== value) setDraft(undefined);
  // Someone who reads the site in French types "1,000" for 1, whatever language the browser is in.
  const comma = usesDecimalComma(htmlLang(useLang().lang));
  const shown = draft && (draft.seen === undefined || draft.seen === value) ? draft.text : value;
  return (
    <input
      autoComplete="off"
      {...rest}
      inputMode="decimal"
      value={shown}
      onChange={(e) => {
        const text = e.target.value;
        // Deleting always works, also when what is left isn't a number for a moment ("1,24,567").
        const v = readAmount(text, comma || usesDecimalComma(navigator.language)) ?? (/^[\d.,\s$_]*$/.test(text) && text.length < shown.length ? "" : undefined);
        if (v === undefined) return;
        setDraft({ text });
        onValue(v);
      }}
      onBlur={() => setDraft(undefined)}
    />
  );
}
