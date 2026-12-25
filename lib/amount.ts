/**
 * What someone typed or pasted into a number field, as a plain number text ("1,000" → "1000", "1,5" → "1.5",
 * "1.234,50" → "1234.50"). Undefined = not a number, so the field ignores that key or paste.
 */
export function readAmount(typed: string): string | undefined {
  const t = typed.replace(/[\s$_]/g, "");
  if (!/^[\d.,]*$/.test(t)) return undefined;
  const dots = t.split(".").length - 1;
  const commas = t.split(",").length - 1;
  if (!commas) return dots > 1 ? undefined : t;
  // The last mark is the decimal one when both are used.
  if (dots) {
    if (t.lastIndexOf(".") > t.lastIndexOf(",")) return dots > 1 ? undefined : t.replace(/,/g, "");
    return commas > 1 ? undefined : t.replace(/\./g, "").replace(",", ".");
  }
  if (commas > 1) return t.replace(/,/g, "");
  // One comma: thousands before exactly three digits, else a decimal comma. "0,125" can only be a decimal.
  return /^[1-9]\d{0,2},\d{3}$/.test(t) ? t.replace(",", "") : t.replace(",", ".");
}
